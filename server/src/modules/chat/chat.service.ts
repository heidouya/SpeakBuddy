import { BadGatewayException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LLM_PROVIDER } from '../llm/llm.tokens.js';
import type { LlmCredentials, LlmProvider } from '../llm/llm.types.js';
import { SessionService } from '../session/session.service.js';
import type { ChatSession } from '../session/session.types.js';
import { ToolsService } from '../tools/tools.service.js';
import { runAgentLoop } from './agent.loop.js';
import { buildChatMessages, type LanguageCode } from './chat.prompt.js';
import type { SendMessageDto } from './dto/send-message.dto.js';
import type { TranslateDto } from './dto/translate.dto.js';
import { buildTranslateMessages } from './translate.prompt.js';

export interface SendMessageResult {
  sessionId: string;
  reply: string;
}

/** 流式对话吐出的事件；控制器按类型翻成 SSE 事件名 */
export type ChatStreamChunk =
  | { type: 'session'; sessionId: string }
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; outcome: 'ok' | 'miss' | 'error'; ms: number }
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
  private readonly maxToolRounds: number;

  constructor(
    private readonly sessions: SessionService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly tools: ToolsService,
    config: ConfigService,
  ) {
    const rounds = Number(config.get<string>('AGENT_MAX_TOOL_ROUNDS') ?? 2);
    // 上限写死在 4：轮数多了只是多烧额度，学习者等不起
    this.maxToolRounds = Number.isFinite(rounds) && rounds > 0 ? Math.min(rounds, 4) : 2;
  }

  /**
   * 非流式对话。保留给不支持流式的回退路径。
   *
   * 这条路不带工具：`chat()` 只回一段文本，拿不到 tool_calls 就没法续第二轮。
   * 需要工具能力请走 `streamMessage`——前端的正常路径本来就是流式。
   */
  async sendMessage(
    dto: SendMessageDto,
    credentials?: LlmCredentials,
  ): Promise<SendMessageResult> {
    const session = await this.sessions.getOrCreate(dto.sessionId);

    const messages = buildChatMessages({
      material: session.material.text,
      language: dto.language,
      history: session.turns,
      userText: dto.text,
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

    const messages = buildChatMessages({
      material: session.material.text,
      language,
      history: session.turns,
      userText: dto.text,
      tools: tools.length > 0,
    });

    yield { type: 'session', sessionId: session.id };

    let reply = '';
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
        const execution = await this.tools.execute(call, { language, sessionId: session.id });
        return { outcome: execution.outcome, content: execution.observation };
      },
    })) {
      if (event.type === 'delta') {
        reply += event.text;
        yield { type: 'delta', text: event.text };
        continue;
      }

      yield { type: 'tool', name: event.call.name, outcome: event.outcome, ms: event.ms };
    }

    const trimmed = reply.trim();
    if (!trimmed) {
      throw new BadGatewayException({
        message: '大模型没有返回内容，请再试一次',
        code: 'llm_empty_reply',
      });
    }

    await this.sessions.appendTurn(session.id, 'user', dto.text);
    await this.sessions.appendTurn(session.id, 'assistant', trimmed);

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

  /** 供后续「重新开始练习」使用，当前前端还没调用 */
  resetSession(id: string): Promise<ChatSession> {
    return this.sessions.resetTurns(id);
  }
}