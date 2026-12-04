import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseModule } from '../database/database.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmbeddingService } from './embedding.service.js';
import { MemoryVocabStore } from './memory-vocab.store.js';
import { PrismaVocabStore } from './prisma-vocab.store.js';
import { VocabController } from './vocab.controller.js';
import { VOCAB_STORE } from './vocab.tokens.js';
import type { VocabStore } from './vocab.types.js';

/**
 * 生词本存储模块：对外只暴露 `VOCAB_STORE` 这个令牌。
 *
 * 选择逻辑放在工厂里而不是各个工具里：工具不该关心「现在存在哪」，
 * 它只调用 save / list；换存储、加缓存都在这一层解决。
 */
@Module({
  imports: [DatabaseModule],
  controllers: [VocabController],
  providers: [
    EmbeddingService,
    {
      provide: VOCAB_STORE,
      inject: [ConfigService, PrismaService],
      useFactory: (config: ConfigService, prisma: PrismaService): VocabStore => {
        const store: VocabStore = prisma.configured
          ? new PrismaVocabStore(prisma)
          : new MemoryVocabStore();

        new Logger('VocabModule').log(
          store.kind === 'postgres'
            ? '生词本存储：Postgres'
            : '生词本存储：进程内存（未配置 DATABASE_URL）',
        );

        return store;
      },
    },
  ],
  exports: [VOCAB_STORE, EmbeddingService],
})
export class VocabModule {}
