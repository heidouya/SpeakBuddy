import { HttpException } from '@nestjs/common';

/**
 * 失败分类与时间预算。
 *
 * 这两件事放一起，是因为它们互相牵制：能不能重试，取决于「剩下的预算够不够再试一次」。
 */

/**
 * 「这次没成，但换个时机可能成」——值得再试一次。
 *
 * 故意不包含：密钥无效、余额不足、请求被拒（材料太长）、密钥缺失。
 * 这几种重试多少次都是一样的结果，只会多花一次额度、多让用户等一轮。
 */
const RETRYABLE_CODES = new Set([
  'llm_timeout',
  'llm_unreachable',
  'llm_rate_limited',
  'llm_unavailable',
]);

/** 从带 code 的 HttpException 里取错误码 */
export function llmErrorCode(error: unknown): string | undefined {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'object' && response !== null) {
      const code = (response as { code?: unknown }).code;
      if (typeof code === 'string') {
        return code;
      }
    }
  }
  return undefined;
}

export function isRetryableLlmError(error: unknown): boolean {
  const code = llmErrorCode(error);
  return code ? RETRYABLE_CODES.has(code) : false;
}

/**
 * 这家厂商不行了，换一家可能有救。
 *
 * 比「可重试」宽一点：密钥被拒、余额不足是这一家的问题，换家照样能干活；
 * 「请求被拒」是请求本身的问题（材料太长），换谁都得拒，所以不换。
 */
const FALLBACKABLE_CODES = new Set([
  ...RETRYABLE_CODES,
  'llm_key_invalid',
  'llm_server_key_invalid',
  'llm_insufficient_balance',
]);

export function isFallbackableLlmError(error: unknown): boolean {
  const code = llmErrorCode(error);
  return code ? FALLBACKABLE_CODES.has(code) : false;
}

/** 厂商在 429 上给的建议等待时间，贴在异常上带出来 */
const RETRY_AFTER = Symbol('llm.retryAfterMs');

export function withRetryAfter<T extends object>(error: T, milliseconds: number): T {
  (error as Record<symbol, unknown>)[RETRY_AFTER] = milliseconds;
  return error;
}

export function retryAfterMsOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const value = (error as Record<symbol, unknown>)[RETRY_AFTER];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 一次对话的时间预算。
 *
 * 跨多次尝试共享：超时、退避等待都从里面扣，扣完了就不再重试，
 * 免得「重试三次」把用户的等待拖成三倍。
 */
export class LlmBudget {
  private readonly deadline: number;

  constructor(totalMs: number) {
    this.deadline = Date.now() + Math.max(0, totalMs);
  }

  get remainingMs(): number {
    return Math.max(0, this.deadline - Date.now());
  }

  get expired(): boolean {
    return this.remainingMs <= 0;
  }
}

/** 把「秒」形式的 Retry-After 解析成毫秒，认不出来就忽略 */
export function parseRetryAfter(header: string | null | undefined): number | undefined {
  if (!header) {
    return undefined;
  }

  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }

  const date = Date.parse(header);
  if (Number.isFinite(date)) {
    return Math.max(0, date - Date.now());
  }

  return undefined;
}