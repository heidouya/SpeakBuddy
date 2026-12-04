import type { LlmProviderId } from '../llm/llm.providers.js';

/** 一次模型调用的结局：正常结束、报错、调用方中途放弃（客户端断开） */
export type LlmCallOutcome = 'ok' | 'error' | 'aborted';

export type LlmCallKind = 'chat' | 'stream' | 'verify';

/**
 * 一次模型调用的流水。
 *
 * 只记工程事实：试了几次、按顺序打了哪些厂商、首字与总耗时、结局。
 * 不记提示词、不记回复正文、不记密钥——这些东西在排障时很有诱惑力，
 * 但一旦落进内存快照就可能被接口带出去。
 */
export interface LlmCallTrace {
  /** 结束时间戳，毫秒 */
  at: number;
  kind: LlmCallKind;
  outcome: LlmCallOutcome;
  /** 出错时的错误码，和前端看到的是同一套 */
  code?: string;
  /** 按尝试顺序记录的厂商，重试同一家会出现重复 */
  providers: LlmProviderId[];
  /** 上游一共被打了几次 */
  attempts: number;
  /** 是否真的换了厂商（换个说法：候选链有没有往后走） */
  fallback: boolean;
  /** 流式下第一个字到达的耗时；非流式没有这一项 */
  firstTokenMs?: number;
  totalMs: number;
  /** 最终交给调用方的文本长度，用来对「回复是不是空的」有个数 */
  chars?: number;
}

export interface LlmLatencySummary {
  count: number;
  p50: number;
  p95: number;
  max: number;
}

/** 一次工具调用的结局：正常返回、查不到（不算错）、抛异常 */
export type ToolCallOutcome = 'ok' | 'miss' | 'error';

/**
 * 一次工具调用的流水。
 * 和模型调用一样只记工程事实：工具名、结局、耗时，不记参数与返回正文——
 * 生词本里会出现学习者自己说的话，那些不该从指标接口漏出去。
 */
export interface ToolCallTrace {
  at: number;
  tool: string;
  outcome: ToolCallOutcome;
  ms: number;
  /** 机器可读的失败原因，例如 unknown_tool / bad_arguments / timeout */
  code?: string;
}

export interface ToolMetricsSummary {
  total: number;
  byOutcome: Record<ToolCallOutcome, number>;
  /** 每个工具被调了几次，看得出模型偏好哪个 */
  byTool: Record<string, number>;
  latency: LlmLatencySummary;
  recent: ToolCallTrace[];
}

export interface LlmMetricsSnapshot {
  /** 从进程启动到现在 */
  startedAt: number;
  /** 当前时间，便于看快照有多旧 */
  at: number;
  total: number;
  byOutcome: Record<LlmCallOutcome, number>;
  /** 按错误码分组的失败次数，没失败过就是空对象 */
  byCode: Record<string, number>;
  /** 按厂商分组的尝试次数（含重试），能看出压力都落在谁身上 */
  byProvider: Partial<Record<LlmProviderId, number>>;
  /** 走到第二家及以后的请求数，以及它占总数的比例 */
  fallback: { count: number; rate: number };
  /** 被按 IP 限流拦下的请求数；这些请求没有发起模型调用，不算进 total */
  rateLimited: number;
  latency: {
    firstToken: LlmLatencySummary;
    total: LlmLatencySummary;
  };
  /** 工具调用的次数、结局与耗时；没调过工具时全零 */
  tools: ToolMetricsSummary;
  /** 最近若干条流水，从旧到新 */
  recent: LlmCallTrace[];
}