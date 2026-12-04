import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/**
 * 数据库模块：只提供并导出同一个 PrismaService 客户端。
 * 生词本、会话等需要落库的模块都从这里拿，避免各自 new 一个连接池。
 */
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
