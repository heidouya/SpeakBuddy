import { Logger, Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { MemorySessionStore } from './memory-session.store.js';
import { PrismaSessionStore } from './prisma-session.store.js';
import { SessionService } from './session.service.js';
import { SESSION_STORE } from './session.tokens.js';
import type { SessionStore } from './session.store.js';

/**
 * 会话模块：对外只暴露 `SessionService`，底层存储走 `SESSION_STORE` 令牌。
 *
 * 选实现放在工厂里：服务层不关心「现在存在哪」，配了 DATABASE_URL 走 Postgres，
 * 没配走进程内存，两个实现对外行为一致。
 */
@Module({
  imports: [DatabaseModule],
  providers: [
    SessionService,
    {
      provide: SESSION_STORE,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): SessionStore => {
        const store: SessionStore = prisma.configured
          ? new PrismaSessionStore(prisma)
          : new MemorySessionStore();

        new Logger('SessionModule').log(
          store.kind === 'postgres'
            ? '会话存储：Postgres'
            : '会话存储：进程内存（未配置 DATABASE_URL）',
        );

        return store;
      },
    },
  ],
  exports: [SessionService],
})
export class SessionModule {}
