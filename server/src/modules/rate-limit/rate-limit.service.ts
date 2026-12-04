import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface Bucket {
  /** 当前可用令牌数，可以是小数（按秒匀速回填） */
  tokens: number;
  /** 上次回填的时间戳，毫秒 */
  updatedAt: number;
}

export interface TakeResult {
  allowed: boolean;
  /** 这次是否被拦；被拦时告诉调用方还要等多少毫秒 */
  retryAfterMs: number;
  /** 放行后还剩几个令牌，向下取整给响应头用 */
  remaining: number;
}

/** 顺手清掉长时间没动的 IP，避免被人换着 IP 打时 Map 无限增长 */
const MAX_BUCKETS = 5000;
const IDLE_MS = 10 * 60 * 1000;

/**
 * 按 IP 的令牌桶限流。
 *
 * 为什么是令牌桶而不是「每分钟固定 N 次」：口语练习是突发性的——
 * 一个人开口说一句、拿到回复、再想下一句，中间是空档；
 * 固定窗口会在整分钟边界上把两句话判成超限。令牌桶允许短时间攒着用（burst），
 * 又能把长期速率压在 perMinute 上。
 *
 * 这里是纯内存实现：多实例部署时每个实例各算各的，真实总量会是 N 倍；
 * 要严格就得把桶挪到 Redis，这个项目还用不上。
 */
@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly buckets = new Map<string, Bucket>();

  /** 每秒回填的令牌数 */
  private readonly refillPerSecond: number;
  /** 桶容量，也就是允许的瞬时突发次数 */
  private readonly burst: number;
  readonly enabled: boolean;

  constructor(config: ConfigService) {
    const perMinute = Number(config.get<string>('RATE_LIMIT_PER_MINUTE') ?? 30);
    const burst = Number(config.get<string>('RATE_LIMIT_BURST') ?? 5);
    const disabled = (config.get<string>('RATE_LIMIT_DISABLED') ?? '').trim() === '1';

    this.refillPerSecond = Math.max(0.1, (Number.isFinite(perMinute) ? perMinute : 30) / 60);
    this.burst = Math.max(1, Number.isFinite(burst) ? burst : 5);
    this.enabled = !disabled;

    if (this.enabled) {
      const perMinuteLabel = Math.round(this.refillPerSecond * 60);
      this.logger.log(`按 IP 限流已开启：每分钟 ${perMinuteLabel} 次，突发上限 ${this.burst}`);
    } else {
      this.logger.warn('按 IP 限流已关闭（RATE_LIMIT_DISABLED=1），只应在本地调试时这样配');
    }
  }

  /** 桶容量，给响应头用 */
  get capacity(): number {
    return this.burst;
  }

  take(key: string, now = Date.now()): TakeResult {
    if (!this.enabled) {
      return { allowed: true, retryAfterMs: 0, remaining: this.burst };
    }

    const bucket = this.buckets.get(key) ?? { tokens: this.burst, updatedAt: now };
    this.refill(bucket, now);
    this.sweep(now);

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      this.buckets.set(key, bucket);
      return { allowed: true, retryAfterMs: 0, remaining: Math.floor(bucket.tokens) };
    }

    // 差一个令牌，按回填速度算还要等多久
    const missing = 1 - bucket.tokens;
    const retryAfterMs = Math.ceil((missing / this.refillPerSecond) * 1000);
    this.buckets.set(key, bucket);
    return { allowed: false, retryAfterMs, remaining: 0 };
  }

  /** 测试与「配置改了想立刻生效」用 */
  reset(): void {
    this.buckets.clear();
  }

  /** 当前记了多少个 IP，测试用来看清理逻辑 */
  get size(): number {
    return this.buckets.size;
  }

  private refill(bucket: Bucket, now: number): void {
    const elapsed = Math.max(0, now - bucket.updatedAt);
    bucket.tokens = Math.min(this.burst, bucket.tokens + (elapsed / 1000) * this.refillPerSecond);
    bucket.updatedAt = now;
  }

  /** 超过容量时先清掉长时间没动过的桶，不是按插入顺序踢——正在用的人不该被误伤 */
  private sweep(now: number): void {
    if (this.buckets.size <= MAX_BUCKETS) {
      return;
    }
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.updatedAt > IDLE_MS) {
        this.buckets.delete(key);
      }
    }
  }
}