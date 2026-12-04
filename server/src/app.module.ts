import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ChatModule } from './modules/chat/chat.module.js';
import { FilesModule } from './modules/files/files.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { MetricsModule } from './modules/metrics/metrics.module.js';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module.js';

/**
 * 根模块只负责装配子模块，业务逻辑一律下沉到 src/modules 下的独立模块。
 * 当前挂载：健康检查、对话（会话 + 大模型代理）、文件（上传 + 解析）、指标、限流。
 */
@Module({
  imports: [
    // 读取 server/.env，全局可用；密钥只留在后端进程里
    ConfigModule.forRoot({ isGlobal: true }),
    MetricsModule,
    RateLimitModule,
    HealthModule,
    ChatModule,
    FilesModule,
  ],
})
export class AppModule {}