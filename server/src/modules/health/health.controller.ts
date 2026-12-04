import { Controller, Get } from '@nestjs/common';
import type { HealthStatus } from './health.types.js';

/**
 * 健康检查接口，用于前端启动时探测后端是否可用。
 * 路由前缀 api 在 main.ts 中统一设置，因此实际路径为 GET /api/health。
 */
@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthStatus {
    return {
      status: 'ok',
      service: 'speakbuddy-server',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    };
  }
}