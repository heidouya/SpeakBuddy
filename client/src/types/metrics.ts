import type { LlmProviderId } from './llm'

/** 与后端 metrics.types.ts 对应：只含结构信息，不含提示词与回复正文 */

export type LlmCallOutcome = 'ok' | 'error' | 'aborted'

export type LlmCallKind = 'chat' | 'stream' | 'verify'

export interface LlmCallTrace {
  at: number
  kind: LlmCallKind
  outcome: LlmCallOutcome
  code?: string
  /** 按尝试顺序记录的厂商，重试同一家会出现重复 */
  providers: LlmProviderId[]
  attempts: number
  fallback: boolean
  firstTokenMs?: number
  totalMs: number
  chars?: number
}

export interface LlmLatencySummary {
  count: number
  p50: number
  p95: number
  max: number
}

export interface LlmMetricsSnapshot {
  startedAt: number
  at: number
  total: number
  byOutcome: Record<LlmCallOutcome, number>
  byCode: Record<string, number>
  byProvider: Partial<Record<LlmProviderId, number>>
  fallback: { count: number; rate: number }
  /** 被按 IP 限流拦下的请求数；这些请求没有发起模型调用，不算进 total */
  rateLimited: number
  latency: {
    firstToken: LlmLatencySummary
    total: LlmLatencySummary
  }
  recent: LlmCallTrace[]
}