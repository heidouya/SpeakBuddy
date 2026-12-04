import { BadGatewayException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import {
  LlmBudget,
  isRetryableLlmError,
  llmErrorCode,
  parseRetryAfter,
  retryAfterMsOf,
  withRetryAfter,
} from './llm.retry.js';

describe('llmErrorCode', () => {
  it('取自异常的 code 字段', () => {
    const error = new ServiceUnavailableException({ message: '慢点', code: 'llm_rate_limited' });
    expect(llmErrorCode(error)).toBe('llm_rate_limited');
  });

  it('普通异常没有 code', () => {
    expect(llmErrorCode(new Error('boom'))).toBeUndefined();
    expect(llmErrorCode('boom')).toBeUndefined();
  });
});

describe('isRetryableLlmError', () => {
  it.each(['llm_timeout', 'llm_unreachable', 'llm_rate_limited', 'llm_unavailable'])(
    '%s 值得重试',
    (code) => {
      expect(isRetryableLlmError(new BadGatewayException({ message: 'x', code }))).toBe(true);
    },
  );

  it.each([
    'llm_key_invalid',
    'llm_key_malformed',
    'llm_key_missing',
    'llm_server_key_invalid',
    'llm_insufficient_balance',
    'llm_bad_request',
    'llm_empty_reply',
  ])('%s 重试也是同一个结果，不重试', (code) => {
    expect(isRetryableLlmError(new BadGatewayException({ message: 'x', code }))).toBe(false);
  });

  it('401 的关键是「密钥错了」，不该被当成可重试', () => {
    const error = new UnauthorizedException({ message: 'x', code: 'llm_key_invalid' });
    expect(isRetryableLlmError(error)).toBe(false);
  });

  it('没有 code 的未知异常不重试，避免掩盖真 bug', () => {
    expect(isRetryableLlmError(new Error('boom'))).toBe(false);
  });
});

describe('Retry-After', () => {
  it('贴在异常上带得出来', () => {
    const error = withRetryAfter(
      new ServiceUnavailableException({ message: 'x', code: 'llm_rate_limited' }),
      1500,
    );
    expect(retryAfterMsOf(error)).toBe(1500);
    expect(isRetryableLlmError(error)).toBe(true);
  });

  it('没贴过就是 undefined', () => {
    expect(retryAfterMsOf(new Error('boom'))).toBeUndefined();
  });

  it('秒数与 HTTP 日期都认', () => {
    expect(parseRetryAfter('2')).toBe(2000);
    expect(parseRetryAfter('0')).toBe(0);
    expect(parseRetryAfter(undefined)).toBeUndefined();
    expect(parseRetryAfter('soon')).toBeUndefined();

    const at = new Date(Date.now() + 3000).toUTCString();
    const parsed = parseRetryAfter(at);
    expect(parsed).toBeGreaterThan(1000);
    expect(parsed).toBeLessThanOrEqual(3000);
  });
});

describe('LlmBudget', () => {
  it('刚开始时基本等于总预算', () => {
    const budget = new LlmBudget(500);
    expect(budget.remainingMs).toBeGreaterThan(400);
    expect(budget.expired).toBe(false);
  });

  it('预算为 0 时立刻过期，不会出现负数', () => {
    const budget = new LlmBudget(0);
    expect(budget.remainingMs).toBe(0);
    expect(budget.expired).toBe(true);
  });
});