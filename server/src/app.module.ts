import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './modules/health/health.module.js';

/**
 * 根模块只负责装配子模块，业务逻辑一律下沉到 src/modules 下的独立模块。
 * 当前挂载：健康检查；后续挂载：会话、LLM 代理、文件解析。
 */
@Module({
  imports: [
    // 读取 server/.env，全局可用；密钥只留在后端进程里
    ConfigModule.forRoot({ isGlobal: true }),
    HealthModule,
  ],
})
export class AppModule {}