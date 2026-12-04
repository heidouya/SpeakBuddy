import { Controller, Get, Headers, Query, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MetricsService } from './metrics.service.js';
import type { LlmMetricsSnapshot } from './metrics.types.js';

/**
 * GET /api/metrics：按需打开的运维视图。
 *
 * 配了 METRICS_TOKEN 就必须带 X-Metrics-Token 头或 ?token=，没配就直接可看——
 * 本地开发不该为看一眼耗时去配环境变量，公网实例则必须配上。
 */
@Controller('metrics')
export class MetricsController {
  private readonly token: string;

  constructor(
    private readonly metrics: MetricsService,
    config: ConfigService,
  ) {
    this.token = config.get<string>('METRICS_TOKEN')?.trim() ?? '';
  }

  @Get()
  snapshot(
    @Headers('x-metrics-token') header?: string,
    @Query('token') query?: string,
  ): LlmMetricsSnapshot {
    if (this.token && header !== this.token && query !== this.token) {
      throw new UnauthorizedException({
        message: '需要正确的访问令牌才能查看指标',
        code: 'metrics_forbidden',
      });
    }
    return this.metrics.snapshot();
  }
}