import type { LlmToolCall, LlmToolDefinition } from '../llm/llm.types.js';
import type { ToolCallOutcome } from '../metrics/metrics.types.js';

/** 一次工具执行的上下文：工具可以按练习语种做取舍，但不该关心 HTTP */
export interface ToolContext {
  /** 当前练习语种，取值和 chat.prompt 里的 LanguageCode 一致 */
  language: string;
  sessionId: string;
}

/**
 * 工具交回给模型的内容。
 *
 * `outcome` 区分「正常查到」和「查不到」：查不到也是有效信息，
 * 要告诉模型换条路走，而不是让它以为工具坏了。
 */
export interface ToolResult {
  outcome: Exclude<ToolCallOutcome, 'error'>;
  /** 回填给模型的文本，通常是一段紧凑 JSON；也是工具失败时唯一能被执行的信息 */
  content: string;
}

/**
 * 一个可以被模型调用的工具。
 * 定义直接写成 OpenAI 兼容协议的形状，注册表原样交给模型，中间不做二次翻译。
 */
export interface AgentTool {
  readonly definition: LlmToolDefinition;
  execute(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult>;
}

/** 注册表执行一次调用的产出，同时给模型回填内容与给指标记流水 */
export interface ToolExecution {
  observation: string;
  outcome: ToolCallOutcome;
  code?: string;
  ms: number;
  call: LlmToolCall;
}