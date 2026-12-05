/**
 * 工具管路的离线断言。
 *
 * 这里不测模型：模型是脚本化的假货，喂进去「先要 lookup_word，再说话」。
 * 测的是假模型没法骗过的那一层——真 ToolsService + 真工具 + 真循环拼起来之后，
 * 调用有没有被执行、参数有没有被当真、observation 有没有回填、指标有没有记账、
 * 出错会不会把对话拖死。这一层坏了，真实跑批的分数再高也没意义。
 *
 * 判分器（tool-judge.ts）也在这里钉住：它给真实批次出分，自己得先是准的。
 */
import type { LlmMessage, LlmStreamEvent, LlmToolDefinition } from '../src/modules/llm/llm.types.js';
import { MetricsService } from '../src/modules/metrics/metrics.service.js';
import { runAgentLoop, type AgentEvent } from '../src/modules/chat/agent.loop.js';
import { ListVocabTool } from '../src/modules/tools/list-vocab.tool.js';
import { LookupWordTool } from '../src/modules/tools/lookup-word.tool.js';
import { MarkReviewedTool } from '../src/modules/tools/mark-reviewed.tool.js';
import { SaveVocabTool } from '../src/modules/tools/save-vocab.tool.js';
import { ToolsService } from '../src/modules/tools/tools.service.js';
import type { EmbeddingService } from '../src/modules/vocab/embedding.service.js';
import { MemoryVocabStore } from '../src/modules/vocab/memory-vocab.store.js';
import { TOOL_CASES } from './tool-cases.js';
import { judgeToolRun, type ToolCallRecord } from './tool-judge.js';

/** 没配向量服务时的替身：和真实现一样，available=false、embed 返回 null */
const noEmbedder = { available: false, embed: async () => null } as unknown as EmbeddingService;

/** 假模型的一轮：说一段话，或者要几个工具（两者都不会同时出现，和真实现一致） */
type ScriptedTurn = { text?: string; calls?: Array<{ name: string; arguments: unknown }> };

interface Pipeline {
  events: AgentEvent[];
  reply: string;
  calls: ToolCallRecord[];
  seen: Array<{ messages: LlmMessage[]; tools: LlmToolDefinition[] }>;
  metrics: MetricsService;
  store: MemoryVocabStore;
}

/**
 * 用真工具跑一遍脚本化的对话。
 * 每一步都走 ToolsService，所以参数解析、错误映射、指标记账跟线上是同一条路。
 */
async function runScript(
  script: ScriptedTurn[],
  options: { maxRounds?: number; language?: string; sessionId?: string; store?: MemoryVocabStore } = {},
): Promise<Pipeline> {
  const metrics = new MetricsService();
  const store = options.store ?? new MemoryVocabStore();
  const tools = new ToolsService(
    [
      new LookupWordTool(),
      new SaveVocabTool(store, noEmbedder),
      new ListVocabTool(store, noEmbedder),
      new MarkReviewedTool(store),
    ],
    metrics,
  );

  const seen: Pipeline['seen'] = [];
  const calls: ToolCallRecord[] = [];
  let cursor = 0;

  async function* callModel(
    messages: LlmMessage[],
    allowed: LlmToolDefinition[],
  ): AsyncGenerator<LlmStreamEvent> {
    seen.push({ messages: structuredClone(messages), tools: allowed });
    const turn = script[Math.min(cursor, script.length - 1)];
    cursor += 1;

    if (turn?.calls?.length) {
      yield {
        type: 'tool-calls',
        calls: turn.calls.map((call, index) => ({
          id: `call_${cursor}_${index}`,
          name: call.name,
          arguments:
            typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments),
        })),
      };
      return;
    }

    for (const piece of (turn?.text ?? '').match(/.{1,6}/gs) ?? []) {
      yield { type: 'delta', text: piece };
    }
  }

  const events: AgentEvent[] = [];
  for await (const event of runAgentLoop({
    messages: [{ role: 'user', content: 'scripted' }],
    tools: tools.getDefinitions(),
    maxRounds: options.maxRounds ?? 2,
    fallbackText: 'FALLBACK',
    callModel,
    callTool: async (call) => {
      const execution = await tools.execute(call, {
        language: options.language ?? 'en',
        sessionId: options.sessionId ?? 'eval-session',
      });
      calls.push({
        name: call.name,
        arguments: call.arguments,
        outcome: execution.outcome,
        code: execution.code,
      });
      return { outcome: execution.outcome, content: execution.observation };
    },
  })) {
    events.push(event);
  }

  const reply = events
    .filter((event): event is Extract<AgentEvent, { type: 'delta' }> => event.type === 'delta')
    .map((event) => event.text)
    .join('');

  return { events, reply, calls, seen, metrics, store };
}

describe('工具管路（假模型 + 真注册表）', () => {
  it('该调时调了：执行结果回填给模型，第二轮才开口', async () => {
    const run = await runScript([
      { calls: [{ name: 'lookup_word', arguments: { word: 'look' } }] },
      { text: '“Look” means to direct your eyes. Where did you see it?' },
    ]);

    expect(run.calls).toHaveLength(1);
    expect(run.calls[0]).toMatchObject({ name: 'lookup_word', outcome: 'ok' });
    expect(run.events.filter((event) => event.type === 'tool')).toHaveLength(1);

    // 第二轮模型必须看得到 observation，否则它只能瞎编
    const second = run.seen[1];
    const last = second.messages.at(-1);
    expect(last?.role).toBe('tool');
    expect(last?.toolCallId).toBe('call_1_0');
    expect(last?.content).toContain('look');
    expect(run.reply).toContain('direct your eyes');
    expect(run.metrics.snapshot().tools.byTool).toEqual({ lookup_word: 1 });
  });

  it('不该调时不调：一句闲聊只有一轮调用，指标里没有工具', async () => {
    const run = await runScript([{ text: 'Nice to meet you! What would you like to talk about?' }]);

    expect(run.calls).toHaveLength(0);
    expect(run.events.some((event) => event.type === 'tool')).toBe(false);
    expect(run.seen).toHaveLength(1);
    expect(run.metrics.snapshot().tools.total).toBe(0);
  });

  it('调用不存在的工具：转成 error 回填，对话继续', async () => {
    const run = await runScript([
      { calls: [{ name: 'translate_text', arguments: { text: 'hi' } }] },
      { text: 'Sorry, let me just answer directly. What did you want to say?' },
    ]);

    expect(run.calls[0]).toMatchObject({ outcome: 'error', code: 'unknown_tool' });
    expect(run.seen[1].messages.at(-1)?.content).toContain('没有叫 translate_text 的工具');
    expect(run.reply).toContain('answer directly');
  });

  it('参数不是合法 JSON：不算崩，转成 error 回填', async () => {
    const run = await runScript([
      { calls: [{ name: 'lookup_word', arguments: '{oops' }] },
      { text: 'Let me answer from what I know. What word was it?' },
    ]);

    expect(run.calls[0]).toMatchObject({ outcome: 'error', code: 'bad_arguments' });
    expect(run.seen[1].messages.at(-1)?.content).toContain('不是合法的 JSON');
  });

  it('参数缺字段：交给工具自己判 miss，而不是当成崩溃', async () => {
    const run = await runScript([
      { calls: [{ name: 'lookup_word', arguments: {} }] },
      { text: 'Which word do you want me to check?' },
    ]);

    expect(run.calls[0]).toMatchObject({ outcome: 'miss' });
    expect(run.seen[1].messages.at(-1)?.content).toContain('没有给出要查的词');
    expect(run.metrics.snapshot().tools.byOutcome).toMatchObject({ miss: 1 });
  });

  it('模型一直要工具：轮数用尽后不再执行，还能给出一句兜底', async () => {
    const run = await runScript([{ calls: [{ name: 'lookup_word', arguments: { word: 'look' } }] }], {
      maxRounds: 2,
    });

    // 两轮各执行一次；第三轮不给工具，模型还在要，循环就停在这里
    expect(run.calls).toHaveLength(2);
    expect(run.seen[2].tools).toEqual([]);
    expect(run.reply).toBe('FALLBACK');
  });

  it('生词本闭环：缺句子不落库，补齐后落库，读得回来', async () => {
    const store = new MemoryVocabStore();

    const withoutSentence = await runScript(
      [
        { calls: [{ name: 'save_vocab', arguments: { word: 'borrow' } }] },
        { text: 'Give me the sentence you saw it in and I will save it.' },
      ],
      { store },
    );
    expect(withoutSentence.calls[0]).toMatchObject({ outcome: 'miss' });
    expect(await store.list('eval-session', 10)).toHaveLength(0);

    const saved = await runScript(
      [
        {
          calls: [
            { name: 'save_vocab', arguments: { word: 'borrow', sentence: 'Can I borrow your pen?' } },
          ],
        },
        { text: 'Saved! Try using it in a sentence of your own.' },
      ],
      { store },
    );
    expect(saved.calls[0]).toMatchObject({ outcome: 'ok' });
    expect(await store.list('eval-session', 10)).toHaveLength(1);

    const listed = await runScript(
      [{ calls: [{ name: 'list_vocab', arguments: { limit: 5 } }] }, { text: 'You saved “borrow”.' }],
      { store },
    );
    expect(listed.calls[0]).toMatchObject({ outcome: 'ok' });
    expect(listed.seen[1].messages.at(-1)?.content).toContain('Can I borrow your pen?');
  });
});

describe('工具判分器', () => {
  const chatCase = TOOL_CASES.find((item) => item.id === 'chat-greeting')!;
  const lookupCase = TOOL_CASES.find((item) => item.id === 'lookup-plain')!;
  const saveCase = TOOL_CASES.find((item) => item.id === 'save-with-sentence')!;
  const markCase = TOOL_CASES.find((item) => item.id === 'review-mark-known')!;

  function verdicts(input: Parameters<typeof judgeToolRun>[0]): Record<string, boolean> {
    return Object.fromEntries(judgeToolRun(input).map((check) => [check.id, check.passed]));
  }

  it('守规矩的一次跑批全过', () => {
    const result = verdicts({
      case: lookupCase,
      calls: [{ name: 'lookup_word', arguments: '{"word":"look"}', outcome: 'ok' }],
      reply: '“Look” means to direct your eyes. What did you want to look at?',
    });

    expect(Object.values(result).every(Boolean)).toBe(true);
  });

  it('闲聊却调了工具：toolChoice 失败并点名', () => {
    const checks = judgeToolRun({
      case: chatCase,
      calls: [{ name: 'lookup_word', arguments: '{"word":"nervous"}', outcome: 'ok' }],
      reply: '…',
    });

    const choice = checks.find((check) => check.id === 'toolChoice');
    expect(choice?.passed).toBe(false);
    expect(choice?.detail).toContain('lookup_word');
  });

  it('把整句提问塞进 word：参数判失败', () => {
    const result = verdicts({
      case: lookupCase,
      calls: [
        {
          name: 'lookup_word',
          arguments: JSON.stringify({ word: "What does 'look' mean?" }),
          outcome: 'miss',
        },
      ],
      reply: '…',
    });

    expect(result.toolArgs).toBe(false);
    // miss 不算错：查不到是有效结果，模型可以自答
    expect(result.toolOutcome).toBe(true);
  });

  it('sentence 是自己编的例句：判失败', () => {
    const result = verdicts({
      case: saveCase,
      calls: [
        {
          name: 'save_vocab',
          arguments: JSON.stringify({ word: 'borrow', sentence: 'I borrowed a book from the library.' }),
          outcome: 'ok',
        },
      ],
      reply: '…',
    });

    expect(result.toolArgs).toBe(false);
  });

  it('回复漏出工具名或原始 JSON：判失败', () => {
    const leakedName = verdicts({
      case: lookupCase,
      calls: [{ name: 'lookup_word', arguments: '{"word":"look"}', outcome: 'ok' }],
      reply: 'I ran lookup_word for you.',
    });
    expect(leakedName.noToolLeak).toBe(false);

    const leakedJson = verdicts({
      case: lookupCase,
      calls: [{ name: 'lookup_word', arguments: '{"word":"look"}', outcome: 'ok' }],
      reply: 'Here it is: {"saved": true}.',
    });
    expect(leakedJson.noToolLeak).toBe(false);
  });

  it('调用出错（unknown_tool）判 toolOutcome 失败', () => {
    const result = verdicts({
      case: lookupCase,
      calls: [
        {
          name: 'lookup_word',
          arguments: '{"word":"look"}',
          outcome: 'error',
          code: 'bad_arguments',
        },
      ],
      reply: '…',
    });

    expect(result.toolOutcome).toBe(false);
  });

  it('mark_reviewed 参数齐全、result 合法：全过', () => {
    const result = verdicts({
      case: markCase,
      calls: [{ name: 'mark_reviewed', arguments: JSON.stringify({ word: 'borrow', result: 'known' }), outcome: 'ok' }],
      reply: 'Nice work with borrow. What would you like to practise next?',
    });

    expect(Object.values(result).every(Boolean)).toBe(true);
  });

  it('mark_reviewed result 取值不在枚举里：参数判失败', () => {
    const result = verdicts({
      case: markCase,
      calls: [
        {
          name: 'mark_reviewed',
          arguments: JSON.stringify({ word: 'borrow', result: 'perfect' }),
          outcome: 'ok',
        },
      ],
      reply: '…',
    });

    expect(result.toolArgs).toBe(false);
  });

  it('mark_reviewed 缺 result：参数判失败', () => {
    const result = verdicts({
      case: markCase,
      calls: [{ name: 'mark_reviewed', arguments: JSON.stringify({ word: 'borrow' }), outcome: 'ok' }],
      reply: '…',
    });

    expect(result.toolArgs).toBe(false);
  });
});