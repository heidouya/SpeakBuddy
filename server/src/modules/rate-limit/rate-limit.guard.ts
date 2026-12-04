import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { MetricsService } from '../metrics/metrics.service.js';
import { RATE_LIMIT_KEY } from './rate-limit.decorator.js';
import { RateLimitService } from './rate-limit.service.js';

/**
 * 全局守卫：只拦挂了 @RateLimit() 的路由。
 *
 * 被拦时返回 429 + `Retry-After`（秒），响应体和其它接口一样是 { message, code }，
 * 前端不需要为它写特殊分支——按 code === 'rate_limited' 照常展示就行。
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
    private readonly metrics: MetricsService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const limited = this.reflector.getAllAndOverride<boolean>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!limited || !this.limiter.enabled) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const key = clientKey(request);

    const result = this.limiter.take(key);
    response.setHeader('X-RateLimit-Limit', String(this.limiter.capacity));
    response.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (result.allowed) {
      return true;
    }

    const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
    response.setHeader('Retry-After', String(seconds));
    this.metrics.noteRateLimited();
    this.logger.warn(`限流拦截 ip=${key} path=${request.originalUrl} 需等待 ${seconds}s`);

    throw new HttpException(
      {
        message: `请求有点频繁，请 ${seconds} 秒后再试`,
        code: 'rate_limited',
        retryAfterMs: result.retryAfterMs,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/**
 * 取客户端地址。
 *
 * 只有配了 TRUST_PROXY=1 才信任 X-Forwarded-For 的第一跳——反代后面 req.socket 是反代的地址，
 * 不读这个头所有人会共用同一个桶；但没在反代后面时读它等于让调用方自己报 IP，所以默认不读。
 */
function clientKey(request: Request): string {
  const forwarded = request.headers['x-forwarded-for'];
  const trusted = process.env.TRUST_PROXY === '1';
  if (trusted && typeof forwarded === 'string' && forwarded.length > 0) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) {
      return first;
    }
  }
  return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}