import type { ConfigService } from '@nestjs/config';
import { RateLimitService } from './rate-limit.service.js';

function createLimiter(env: Record<string, string> = {}): RateLimitService {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new RateLimitService(config);
}

describe('RateLimitService', () => {
  it('突发上限之内放行，用完就拒绝并给出等待时间', () => {
    // 每分钟 60 次 → 每秒回填 1 个；突发 3 个
    const limiter = createLimiter({ RATE_LIMIT_PER_MINUTE: '60', RATE_LIMIT_BURST: '3' });
    const now = 1_000_000;

    expect(limiter.take('a', now).allowed).toBe(true);
    expect(limiter.take('a', now).allowed).toBe(true);
    const last = limiter.take('a', now);
    expect(last.allowed).toBe(true);
    expect(last.remaining).toBe(0);

    const blocked = limiter.take('a', now);
    expect(blocked.allowed).toBe(false);
    // 差一个令牌，每秒回填一个，所以要等 1 秒
    expect(blocked.retryAfterMs).toBe(1000);
  });

  it('过一会儿回填令牌，不等满一分钟也能继续', () => {
    const limiter = createLimiter({ RATE_LIMIT_PER_MINUTE: '60', RATE_LIMIT_BURST: '2' });
    const start = 2_000_000;

    limiter.take('a', start);
    limiter.take('a', start);
    expect(limiter.take('a', start).allowed).toBe(false);

    // 过了 500ms 只回填半颗，还是不够
    expect(limiter.take('a', start + 500).allowed).toBe(false);
    // 再过 600ms 攒够一颗
    expect(limiter.take('a', start + 1100).allowed).toBe(true);
  });

  it('令牌不会超过桶容量', () => {
    const limiter = createLimiter({ RATE_LIMIT_PER_MINUTE: '600', RATE_LIMIT_BURST: '2' });
    const start = 3_000_000;

    // 放了一小时再回来，桶里也只有 2 个
    limiter.take('a', start);
    expect(limiter.take('a', start + 3_600_000).remaining).toBe(1);
    expect(limiter.take('a', start + 3_600_000).remaining).toBe(0);
    expect(limiter.take('a', start + 3_600_000).allowed).toBe(false);
  });

  it('不同 IP 各算各的', () => {
    const limiter = createLimiter({ RATE_LIMIT_PER_MINUTE: '60', RATE_LIMIT_BURST: '1' });
    const now = 4_000_000;

    expect(limiter.take('a', now).allowed).toBe(true);
    expect(limiter.take('a', now).allowed).toBe(false);
    expect(limiter.take('b', now).allowed).toBe(true);
  });

  it('RATE_LIMIT_DISABLED=1 时一律放行，本地调试用', () => {
    const limiter = createLimiter({ RATE_LIMIT_DISABLED: '1', RATE_LIMIT_BURST: '1' });
    const now = 5_000_000;

    expect(limiter.enabled).toBe(false);
    for (let index = 0; index < 50; index += 1) {
      expect(limiter.take('a', now).allowed).toBe(true);
    }
  });

  it('配置写错（非数字）时退回默认值，不把自己锁死', () => {
    const limiter = createLimiter({ RATE_LIMIT_PER_MINUTE: 'abc', RATE_LIMIT_BURST: 'xyz' });
    const now = 6_000_000;

    // 默认突发 5
    for (let index = 0; index < 5; index += 1) {
      expect(limiter.take('a', now).allowed).toBe(true);
    }
    expect(limiter.take('a', now).allowed).toBe(false);
  });

  it('reset 之后重新满桶', () => {
    const limiter = createLimiter({ RATE_LIMIT_PER_MINUTE: '60', RATE_LIMIT_BURST: '1' });
    const now = 7_000_000;

    limiter.take('a', now);
    expect(limiter.take('a', now).allowed).toBe(false);
    limiter.reset();
    expect(limiter.take('a', now).allowed).toBe(true);
  });
});