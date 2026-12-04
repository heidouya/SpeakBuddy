import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Prisma 客户端的最小封装，生词本与会话存储共用同一个客户端。
 *
 * 三个刻意的选择：
 * 1. 没有 DATABASE_URL 就根本不建客户端——本地开发不必为了聊天功能先装一个库；
 * 2. 连接失败只告警，不拦启动——库挂了聊天还得能用，依赖库的功能会把错误回填给调用方；
 * 3. 用驱动适配器（@prisma/adapter-pg）而不是 Prisma 自己的查询引擎，
 *    连接池由 `pg` 管，部署时行为和别的 Node 服务一致。
 */
@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly instance: PrismaClient | null;

  constructor(config: ConfigService) {
    const url = config.get<string>('DATABASE_URL')?.trim();

    if (!url) {
      this.instance = null;
      this.logger.log('未配置 DATABASE_URL，持久化功能使用进程内存存储（重启即丢）');
      return;
    }

    this.instance = new PrismaClient({ adapter: new PrismaPg(url) });
  }

  /** 配了库才为真；工厂据此决定用哪个存储实现 */
  get configured(): boolean {
    return this.instance !== null;
  }

  get client(): PrismaClient {
    if (!this.instance) {
      throw new Error('DATABASE_URL 未配置，Prisma 客户端没有初始化');
    }
    return this.instance;
  }

  async onModuleInit(): Promise<void> {
    if (!this.instance) {
      return;
    }

    try {
      // 主动连一次：把「地址写错」「库没起」暴露在启动日志里，而不是第一次读写才炸
      await this.instance.$connect();
      this.logger.log('Postgres 已连接，持久化功能使用数据库存储');
    } catch (error) {
      this.logger.error(
        `Postgres 连接失败（${error instanceof Error ? error.message : String(error)}），依赖库的功能会返回错误，聊天不受影响`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.instance?.$disconnect().catch(() => undefined);
  }
}
