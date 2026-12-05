import type { LlmMessage, LlmStreamEvent, LlmToolCall, LlmToolDefinition } from '../llm/llm.types.js';
import { runAgentLoop, type AgentEvent, type ToolObservation } from './agent.loop.js';

const TOOL: LlmToolDefinition = {
  type: 'function',
  function: {
    name: 'lookup_word',
    description: '查词',
    parameters: { type: 'object', properties: { word: { type: 'string' } } },
  },
};

const LIST_TOOL: LlmToolDefinition = {
  type: 'function',
  function: {
    name: 'list_vocab',
    description: '取出生词本',
    parameters: { type: 'object', properties: {} },
  },
};

const MARK_TOOL: LlmToolDefinition = {
  type: 'function',
  function: {
    name: 'mark_reviewed',
    description: '回写掌握度',
    parameters: { type: 'object', properties: { word: { type: 'string' } } },
  },
};

/** 一段假的模型输出：要么说一句话，要么要一次工具 */
type ScriptedTurn = { text?: string; calls?: LlmToolCall[] };

interface Recorder {
  /** 每次调用时模型看到的完整上下文，用来断言 observation 真的回填了 */
  seen: LlmMessage[][];
  /** 每次调用允许用哪些工具，空数组表示这一轮禁用了工具 */
  allowedTools: LlmToolDefinition[][];
}

function fakeModel(script: ScriptedTurn[]): {
  callModel: (messages: LlmMessage[], tools: LlmToolDefinition[]) => AsyncGenerator<LlmStreamEvent>;
  record: Recorder;
} {
  const record: Recorder = { seen: [], allowedTools: [] };
  let index = 0;

  async function* callModel(
    messages: LlmMessage[],
    tools: LlmToolDefinition[],
  ): AsyncGenerator<LlmStreamEvent> {
    // 深拷贝一份：循环内部会往这个数组里追加消息，不拷的话断言看到的是同一个引用
    record.seen.push(structuredClone(messages));
    record.allowedTools.push(tools);
    const turn = script[Math.min(index, script.length - 1)];
    index += 1;

    if (turn.calls?.length) {
      yield { type: 'tool-calls', calls: turn.calls };
      return;
    }

    for (const piece of (turn.text ?? '').match(/.{1,4}/gs) ?? []) {
      yield { type: 'delta', text: piece };
    }
  }

  return { callModel, record };
}

function lookupCall(id = 'call_1', word = 'look'): LlmToolCall {
  return { id, name: 'lookup_word', arguments: JSON.stringify({ word }) };
}

async function collect(events: AsyncGenerator<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const event of events) {
    out.push(event);
  }
  return out;
}

function textOf(events: AgentEvent[]): string {
  return events
    .filter((event): event is Extract<AgentEvent, { type: 'delta' }> => event.type === 'delta')
    .map((event) => event.text)
    .join('');
}

describe('runAgentLoop', () => {
  const baseMessages: LlmMessage[] = [
    { role: 'system', content: 'be nice' },
    { role: 'user', content: 'what does look mean?' },
  ];

  it('不该调工具时不调：第一次就说完，模型只被打一次', async () => {
    const { callModel, record } = fakeModel([{ text: 'It means to see something.' }]);
    const callTool = vi.fn(async (): Promise<ToolObservation> => ({
      outcome: 'ok',
      content: '{}',
    }));

    const events = await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [TOOL],
        maxRounds: 2,
        fallbackText: 'fallback',
        callModel,
        callTool,
      }),
    );

    expect(textOf(events)).toBe('It means to see something.');
    expect(events.some((event) => event.type === 'tool')).toBe(false);
    expect(record.seen).toHaveLength(1);
    expect(callTool).not.toHaveBeenCalled();
  });

  it('该调时调：执行工具，把结果作为 observation 回填后再开口', async () => {
    const { callModel, record } = fakeModel([
      { calls: [lookupCall()] },
      { text: 'Look means to see.' },
    ]);
    const callTool = vi.fn(async (): Promise<ToolObservation> => ({
      outcome: 'ok',
      content: '{"word":"look","meanings":["看"]}',
    }));

    const events = await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [TOOL],
        maxRounds: 2,
        fallbackText: 'fallback',
        callModel,
        callTool,
      }),
    );

    expect(callTool).toHaveBeenCalledTimes(1);
    expect(textOf(events)).toBe('Look means to see.');

    const toolEvent = events.find((event) => event.type === 'tool');
    expect(toolEvent).toMatchObject({ outcome: 'ok' });

    // 第二次调用必须看到「上一轮要了哪个工具」和「工具返回了什么」
    const second = record.seen[1];
    const assistant = second.find((message) => message.role === 'assistant');
    const toolMessage = second.find((message) => message.role === 'tool');

    expect(assistant?.toolCalls?.[0]?.name).toBe('lookup_word');
    expect(toolMessage?.toolCallId).toBe('call_1');
    expect(toolMessage?.content).toContain('看');
  });

  it('工具报错回填：对话不中断，模型照样给出回复', async () => {
    const { callModel, record } = fakeModel([
      { calls: [lookupCall()] },
      { text: 'I think it means to see.' },
    ]);
    const callTool = vi.fn(async (): Promise<ToolObservation> => {
      throw new Error('词表炸了');
    });

    const events = await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [TOOL],
        maxRounds: 2,
        fallbackText: 'fallback',
        callModel,
        callTool,
      }),
    );

    expect(textOf(events)).toBe('I think it means to see.');
    const toolEvent = events.find((event) => event.type === 'tool');
    expect(toolEvent).toMatchObject({ outcome: 'error' });

    const observation = record.seen[1].find((message) => message.role === 'tool');
    expect(observation?.content).toContain('词表炸了');
  });

  it('查不到也回填，不让模型以为工具坏了', async () => {
    const { callModel, record } = fakeModel([
      { calls: [lookupCall('call_1', 'zzz')] },
      { text: 'That word is unusual.' },
    ]);
    const callTool = async (): Promise<ToolObservation> => ({
      outcome: 'miss',
      content: '{"found":false,"note":"本地词表里没有这个词"}',
    });

    const events = await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [TOOL],
        maxRounds: 2,
        fallbackText: 'fallback',
        callModel,
        callTool,
      }),
    );

    expect(events.find((event) => event.type === 'tool')).toMatchObject({ outcome: 'miss' });
    const observation = record.seen[1].find((message) => message.role === 'tool');
    expect(observation?.content).toContain('found');
  });

  it('超出轮数上限就停：最后一轮不给工具，模型只能回答', async () => {
    // 模型一直要工具，验证循环不会无限转
    const { callModel, record } = fakeModel([{ calls: [lookupCall()] }]);
    const callTool = vi.fn(async (): Promise<ToolObservation> => ({
      outcome: 'ok',
      content: '{}',
    }));

    const events = await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [TOOL],
        maxRounds: 2,
        fallbackText: '先说这一句吧。',
        callModel,
        callTool,
      }),
    );

    // 两轮工具 + 一次不给工具的收尾
    expect(record.seen).toHaveLength(3);
    expect(record.allowedTools[0]).toHaveLength(1);
    expect(record.allowedTools[1]).toHaveLength(1);
    expect(record.allowedTools[2]).toEqual([]);

    // 工具调了两次就不再调了
    expect(callTool).toHaveBeenCalledTimes(2);

    // 兜底文案兜住，用户不会对着空屏幕
    expect(textOf(events)).toBe('先说这一句吧。');
  });

  it('复习链跨多轮：取词 → 回写 → 开口，前两轮 observation 逐轮回填', async () => {
    const listCall: LlmToolCall = { id: 'call_list', name: 'list_vocab', arguments: '{}' };
    const markCall: LlmToolCall = {
      id: 'call_mark',
      name: 'mark_reviewed',
      arguments: JSON.stringify({ word: 'look', result: 'known' }),
    };
    const { callModel, record } = fakeModel([
      { calls: [listCall] },
      { calls: [markCall] },
      { text: 'You know look well. Shall we try borrow?' },
    ]);
    const callTool = vi.fn(async (call): Promise<ToolObservation> => ({
      outcome: 'ok',
      content: call.name === 'list_vocab' ? '{"entries":[{"word":"look"}]}' : '{"status":"reviewing"}',
    }));

    const events = await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [LIST_TOOL, MARK_TOOL],
        maxRounds: 3,
        fallbackText: 'fallback',
        callModel,
        callTool,
      }),
    );

    expect(callTool).toHaveBeenCalledTimes(2);
    const toolNames = events
      .filter((event): event is Extract<AgentEvent, { type: 'tool' }> => event.type === 'tool')
      .map((event) => event.call.name);
    expect(toolNames).toEqual(['list_vocab', 'mark_reviewed']);

    // 第三轮开口前，上下文里要带齐前两次工具回填
    const third = record.seen[2];
    expect(third.filter((message) => message.role === 'tool')).toHaveLength(2);
    expect(textOf(events)).toContain('know look well');
  });

  it('不改调用方传进来的消息数组', async () => {
    const { callModel } = fakeModel([{ calls: [lookupCall()] }, { text: 'ok' }]);

    await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [TOOL],
        maxRounds: 2,
        fallbackText: 'fallback',
        callModel,
        callTool: async () => ({ outcome: 'ok', content: '{}' }),
      }),
    );

    expect(baseMessages).toHaveLength(2);
  });

  it('没配工具时就是一条普通流式回复', async () => {
    const { callModel, record } = fakeModel([{ text: 'Hello!' }]);

    const events = await collect(
      runAgentLoop({
        messages: baseMessages,
        tools: [],
        maxRounds: 2,
        fallbackText: 'fallback',
        callModel,
        callTool: async () => ({ outcome: 'ok', content: '{}' }),
      }),
    );

    expect(textOf(events)).toBe('Hello!');
    expect(record.allowedTools[0]).toEqual([]);
  });
});