import { Module } from '@nestjs/common';
import { HealthModule } from './modules/health/health.module.js';

/**
 * 根模块只负责装配子模块，业务逻辑一律下沉到 src/modules 下的独立模块。
 * 当前阶段只有健康检查模块，后续依次挂载文件模块、会话模块、LLM 代理模块。
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}