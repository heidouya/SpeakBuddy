import { BadGatewayException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LLM_PROVIDER } from '../llm/llm.tokens.js';
import type { LlmCredentials, LlmProvider } from '../llm/llm.types.js';
import { SessionService } from '../session/session.service.js';
import type { ChatSession, ChatTurn } from '../session/session.types.js';
import { ToolsService } from '../tools/tools.service.js';
import { runAgentLoop } from './agent.loop.js';
import { buildChatMessages, type LanguageCode } from './chat.prompt.js';
import {
  applyToolResult,
  detectPlanKind,
  isToolAllowed,
  planPhase,
  startPlan,
  type Plan,
} from './planner.js';
import { safeToolArgs, type StoredToolStep, type ToolStepArgs } from './trace.js';
import { buildCustomScenario, matchScenario } from '../tools/scenarios.data.js';
import { buildWrapupMessages } from './wrapup.prompt.js';
import type { ScenarioDto } from './dto/scenario.dto.js';
import type { WrapupDto } from './dto/wrapup.dto.js';
import type { SessionScenario } from '../session/session.types.js';
import { buildSummaryMessages, capSummary, shouldCompact, splitRecent } from './compaction.js';
import type { SendMessageDto } from './dto/send-message.dto.js';
import type { TranslateDto } from './dto/translate.dto.js';
import { buildTranslateMessages } from './translate.prompt.js';
import { VOCAB_STORE } from '../vocab/vocab.tokens.js';
import type { VocabStore } from '../vocab/vocab.types.js';
import { pickWeakWords } from '../vocab/weak-spots.js';
import { buildReport, type PracticeReport } from './report.js';

export interface SendMessageResult {
  sessionId: string;
  reply: string;
}

/** 流式对话吐出的事件；控制器按类型翻成 SSE 事件名 */
export type ChatStreamChunk =
  | { type: 'session'; sessionId: string }
  | { type: 'delta'; text: string }
  | {
      type: 'tool'
      /** 本次回复内的工具步骤序号，从 1 开始，方便界面排成一条时间线 */
      step: number
      name: string
      outcome: 'ok' | 'miss' | 'error'
      ms: number
      /** 编排计划当前阶段；自由对话为 idle */
      phase: string
      /** 挑出来可安全展示的短参数，不含整句与原始 JSON */
      args: ToolStepArgs
    }
  | { type: 'done'; reply: string };

/** 工具轮数用尽、模型还在要工具时的兜底；用练习语种说，别突然冒一句英文 */
const TOOL_FALLBACK: Record<LanguageCode, string> = {
  en: 'Sorry, I could not look that up just now. Could you say the word again?',
  ja: 'すみません、今ちょっと調べられませんでした。もう一度その言葉を言ってもらえますか。',
  zh: '不好意思，刚才没查到。你能再说一遍那个词吗？',
  ko: '죄송해요, 방금 그 단어를 찾지 못했어요. 다시 한 번 말씀해 주시겠어요?',
  fr: 'Désolé, je n’ai pas pu vérifier ça. Tu peux répéter le mot ?',
  de: 'Entschuldigung, das konnte ich gerade nicht nachschlagen. Kannst du das Wort noch einmal sagen?',
};

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly maxToolRounds: number;

  constructor(
    private readonly sessions: SessionService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly tools: ToolsService,
    @Inject(VOCAB_STORE) private readonly vocab: VocabStore,
    config: ConfigService,
  ) {
    const rounds = Number(config.get<string>('AGENT_MAX_TOOL_ROUNDS') ?? 3);
    // 上限写死在 4：复习链要「取词 → 补义 → 回写」三轮，再多只是多烧额度
    this.maxToolRounds = Number.isFinite(rounds) && rounds > 0 ? Math.min(rounds, 4) : 3;
  }

  /**
   * 非流式对话。保留给不支持流式的回退路径。
   *
   * 这条路不带工具：`chat()` 只回一段文本，拿不到 tool_calls 就没法续第二轮。
   * 需要工具能力请走 `streamMessage`——前端的正常路径本来就是流式。
   */
  /**
   * 拼装本轮上下文：最近原话 + 早期滚动摘要。
   * 摘要只在旧对话攒够一批时重算；失败沿用旧摘要，不挡正常回复。
   */
  private async prepareContext(
    session: ChatSession,
    language: LanguageCode,
    credentials?: LlmCredentials,
  ): Promise<{ summary: string | null; recent: ChatTurn[] }> {
    const { recent, stale } = splitRecent(session.turns);
    let summary = session.summary;

    if (shouldCompact(session.turns, summary, session.summaryUpTo)) {
      try {
        const merged = await this.llm.chat(
          buildSummaryMessages(summary, stale, language),
          { temperature: 0.2, maxTokens: 200 },
          credentials,
        );
        const capped = capSummary(merged);
        if (capped) {
          summary = capped;
          await this.sessions.setSummary(session.id, capped, stale.length);
        }
      } catch (error) {
        // 摘要失败不挡回复：沿用旧摘要（或纯窗口），下一轮再试
        this.logger.warn(
          `上下文摘要生成失败（${error instanceof Error ? error.message : String(error)}），沿用现有上下文`,
        );
      }
    }

    return { summary, recent };
  }

  /**
   * 挑出本会话最不熟的几条存词，作为提示词里的轻提醒；
   * 生词本读失败不挡正常对话，退回空清单。
   */
  private async weakWords(sessionId: string): Promise<string[]> {
    try {
      const records = await this.vocab.list(sessionId, 20);
      return pickWeakWords(records, 3).map((record) => record.word);
    } catch (error) {
      this.logger.warn(`读取不熟词条失败，本轮不带弱点提醒（${error instanceof Error ? error.message : String(error)}）`);
      return [];
    }
  }

  async sendMessage(
    dto: SendMessageDto,
    credentials?: LlmCredentials,
  ): Promise<SendMessageResult> {
    const session = await this.sessions.getOrCreate(dto.sessionId);
    const { summary, recent } = await this.prepareContext(
      session,
      dto.language ?? 'en',
      credentials,
    );
    const weakWords = await this.weakWords(session.id);

    const messages = buildChatMessages({
      material: session.material.text,
      language: dto.language,
      history: recent,
      summary,
      userText: dto.text,
      scenario: session.scenario,
      weakWords,
    });

    // 先请求模型，成功后再写入历史：调用失败不会污染上下文
    const reply = await this.llm.chat(messages, undefined, credentials);

    await this.sessions.appendTurn(session.id, 'user', dto.text);
    await this.sessions.appendTurn(session.id, 'assistant', reply);

    return { sessionId: session.id, reply };
  }

  /**
   * 流式版本：先告诉前端会话 id，再逐段吐文本，最后落历史。
   *
   * 中间可能夹着工具轮：模型先要 lookup_word，执行结果回填后它才真正开口。
   * 每轮都是一次独立的大模型调用，各自的超时预算互不影响（见 llm.types 的分层说明）。
   *
   * 历史仍然只有「全部拿到之后」才写：客户端中途断开等于这次没成，
   * 写一半的回复进去会让下一轮上下文莫名其妙。
   */
  async *streamMessage(
    dto: SendMessageDto,
    credentials?: LlmCredentials,
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamChunk> {
    const session = await this.sessions.getOrCreate(dto.sessionId);
    const language = dto.language ?? 'en';
    const tools = this.tools.getDefinitions();
    const { summary, recent } = await this.prepareContext(session, language, credentials);
    const weakWords = await this.weakWords(session.id);

    const messages = buildChatMessages({
      material: session.material.text,
      language,
      history: recent,
      summary,
      userText: dto.text,
      tools: tools.length > 0,
      scenario: session.scenario,
      weakWords,
    });

    yield { type: 'session', sessionId: session.id };

    let reply = '';
    let toolStep = 0;
    const traceSteps: StoredToolStep[] = [];
    // 按意图起编排计划；自由对话不收紧工具，复习链按步骤放行
    let plan: Plan = startPlan(detectPlanKind(dto.text, language));
    for await (const event of runAgentLoop({
      messages,
      tools,
      maxRounds: this.maxToolRounds,
      fallbackText: TOOL_FALLBACK[language] ?? TOOL_FALLBACK.en,
      callModel: (turnMessages, turnTools) =>
        this.llm.streamTurn(
          turnMessages,
          { signal, tools: turnTools.length > 0 ? turnTools : undefined },
          credentials,
        ),
      callTool: async (call) => {
        // 计划这一步还不放行的工具，不真正执行，回填一句受控说明让模型收尾
        if (!isToolAllowed(plan, call.name)) {
          return {
            outcome: 'miss',
            content: '当前练习步骤还不到这一步，先用已有的内容继续带练或收尾。',
          };
        }
        const execution = await this.tools.execute(call, { language, sessionId: session.id });
        plan = applyToolResult(plan, call.name, execution.outcome);
        return { outcome: execution.outcome, content: execution.observation };
      },
    })) {
      if (event.type === 'delta') {
        reply += event.text;
        yield { type: 'delta', text: event.text };
        continue;
      }

      toolStep += 1;
      const step: StoredToolStep = {
        step: toolStep,
        name: event.call.name,
        outcome: event.outcome,
        ms: event.ms,
        phase: planPhase(plan),
        args: safeToolArgs(event.call.arguments),
      };
      traceSteps.push(step);
      yield { type: 'tool', ...step };
    }

    const trimmed = reply.trim();
    if (!trimmed) {
      throw new BadGatewayException({
        message: '大模型没有返回内容，请再试一次',
        code: 'llm_empty_reply',
      });
    }

    await this.sessions.appendTurn(session.id, 'user', dto.text);
    await this.sessions.appendTurn(session.id, 'assistant', trimmed, traceSteps);

    yield { type: 'done', reply: trimmed };
  }

  /** 直译一条 Buddy 回复成中文；不写会话历史，失败也不影响对话上下文 */
  async translateReply(
    dto: TranslateDto,
    credentials?: LlmCredentials,
  ): Promise<{ translation: string }> {
    const messages = buildTranslateMessages(dto.text, dto.language);
    const translation = await this.llm.chat(messages, { temperature: 0.2 }, credentials);
    return { translation };
  }

  /** 开启（或切换）一个角色扮演情景；卡片挂到当前会话并随会话落库；free 回到自由对话 */
  async startScenario(dto: ScenarioDto): Promise<{ scenario: SessionScenario | null }> {
    const session = await this.sessions.getOrCreate(dto.sessionId);
    if (dto.free) {
      await this.sessions.setScenario(session.id, null);
      return { scenario: null };
    }
    const card = dto.custom?.trim()
      ? buildCustomScenario(dto.custom)
      : matchScenario(dto.topic ?? '');
    await this.sessions.setScenario(session.id, card);
    return { scenario: card };
  }

  /** 给本轮练习出一段简短小结；只读历史，不写回会话上下文 */
  async wrapup(
    dto: WrapupDto,
    credentials?: LlmCredentials,
  ): Promise<{ summary: string }> {
    const session = await this.sessions.getOrCreate(dto.sessionId);
    const messages = buildWrapupMessages(
      session.turns,
      dto.language ?? 'en',
      session.scenario,
    );
    const summary = await this.llm.chat(messages, { temperature: 0.2, maxTokens: 220 }, credentials);
    return { summary };
  }

  /** 汇总本轮练习的复盘报告：轮次、工具轨迹分布、不熟词条；只读不落库 */
  async report(sessionId: string): Promise<PracticeReport> {
    const session = await this.sessions.find(sessionId);
    if (!session) {
      throw new NotFoundException({ message: '会话不存在', code: 'chat_session_not_found' });
    }

    let weakWords: string[] = [];
    try {
      const records = await this.vocab.list(sessionId, 20);
      weakWords = pickWeakWords(records, 3).map((record) => record.word);
    } catch (error) {
      this.logger.warn(`复盘报告读取生词本失败，弱点清单留空（${error instanceof Error ? error.message : String(error)}）`);
    }

    return buildReport(session, weakWords);
  }

  /** 供后续「重新开始练习」使用，当前前端还没调用 */
  resetSession(id: string): Promise<ChatSession> {
    return this.sessions.resetTurns(id);
  }
}