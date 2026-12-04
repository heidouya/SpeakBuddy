import type {
  LlmMessage,
  LlmStreamEvent,
  LlmToolCall,
  LlmToolDefinition,
} from '../llm/llm.types.js';

/** 工具交回给模型的一句话；失败也要是可读的说明，否则模型会对着空字符串瞎编 */
export interface ToolObservation {
  outcome: 'ok' | 'miss' | 'error';
  content: string;
}

/** agent 循环往外吐的东西：给用户看的文字，和给界面看的「刚查了什么」 */
export type AgentEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; call: LlmToolCall; outcome: ToolObservation['outcome']; ms: number };

export interface AgentLoopOptions {
  /** 首轮请求的消息（system + 历史 + 本轮输入），循环内部会往后追加 */
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  /** 允许的「工具轮」数：超出后这一轮不再给工具，逼模型直接回答 */
  maxRounds: number;
  /** 轮数用尽还是一句话都没说出来时的兜底，保证用户总能看到东西 */
  fallbackText: string;
  /** 跑一轮模型调用；tools 为空表示这一轮不许调工具 */
  callModel: (
    messages: LlmMessage[],
    tools: LlmToolDefinition[],
  ) => AsyncGenerator<LlmStreamEvent>;
  /** 执行一次工具调用；这一层不捕获异常，由 ToolsService 保证不抛 */
  callTool: (call: LlmToolCall) => Promise<ToolObservation>;
}

/**
 * 最小可用的 agent loop：模型要么直接说话，要么先要工具。
 *
 * 三种情况都必须能正常收场，这是这一层的全部职责：
 * 1. 不该调工具时不调——第一次就吐完文字，循环直接结束；
 * 2. 工具报错不中断对话——错误作为 observation 回填，模型据此换个说法；
 * 3. 轮数用尽要停——最后一次不给工具，模型只能回答；
 *    万一它还在要工具，就用 fallbackText 兜底，绝不把用户晾在那里。
 *
 * 写成纯函数是为了能离线断言：给个假模型就能测「该调时调了、不该调时没调」。
 */
export async function* runAgentLoop(options: AgentLoopOptions): AsyncGenerator<AgentEvent> {
  const { messages, tools, maxRounds, fallbackText, callModel, callTool } = options;

  // 不改调用方传进来的数组：上下文由 ChatService 持有，这里只是临时接一段
  const transcript: LlmMessage[] = [...messages];
  let spoke = false;

  for (let round = 0; round <= maxRounds; round += 1) {
    const allowTools = round < maxRounds && tools.length > 0;
    let roundText = '';
    let calls: LlmToolCall[] = [];

    for await (const event of callModel(transcript, allowTools ? tools : [])) {
      if (event.type === 'delta') {
        roundText += event.text;
        spoke = true;
        yield { type: 'delta', text: event.text };
      } else {
        calls = event.calls;
      }
    }

    if (calls.length === 0) {
      // 模型这次没要工具：要么已经答完，要么就是不想答（交给上层判空）
      return;
    }

    if (!allowTools) {
      // 最后一轮已经不给工具了，模型还在要：不能再执行，否则上限形同虚设
      break;
    }

    // 把「我要调这些工具」记进上下文，否则下一轮模型不知道这些 observation 是哪来的
    transcript.push({
      role: 'assistant',
      content: roundText,
      toolCalls: calls,
    });

    for (const call of calls) {
      const startedAt = Date.now();
      let observation: ToolObservation;

      try {
        observation = await callTool(call);
      } catch (error) {
        // ToolsService 已经兜过一层；这里再兜一层是为了这个函数单独被调用时也不炸
        const message = error instanceof Error ? error.message : String(error);
        observation = {
          outcome: 'error',
          content: `工具执行失败（${message}），这次没查到。用你自己的知识回答。`,
        };
      }

      yield {
        type: 'tool',
        call,
        outcome: observation.outcome,
        ms: Date.now() - startedAt,
      };

      transcript.push({
        role: 'tool',
        toolCallId: call.id,
        content: observation.content,
      });
    }
  }

  // 走到这里说明「不给工具的最后一轮」模型还在要工具，属于模型不听话
  if (!spoke) {
    yield { type: 'delta', text: fallbackText };
  }
}