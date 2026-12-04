import type { PrismaService } from './prisma.service.js';
import type { SaveVocabInput, VocabRecord, VocabStore } from './vocab.types.js';

/** 数据库里的一行，字段名与 schema.prisma 对齐 */
interface VocabRow {
  id: string;
  sessionId: string;
  word: string;
  language: string;
  sentence: string;
  source: string | null;
  createdAt: Date;
}

function toRecord(row: VocabRow): VocabRecord {
  return {
    id: row.id,
    sessionId: row.sessionId,
    word: row.word,
    language: row.language,
    sentence: row.sentence,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Postgres 版生词本。
 *
 * 去重靠 `vocab_entries` 上的复合唯一约束（session_id + word + language），
 * 保存走 upsert：重复说「记一下 look」不会堆出十条，只会把出处更新成新的那句。
 */
export class PrismaVocabStore implements VocabStore {
  readonly kind = 'postgres' as const;

  constructor(private readonly prisma: PrismaService) {}

  async save(input: SaveVocabInput): Promise<VocabRecord> {
    const row = await this.prisma.client.vocabEntry.upsert({
      where: {
        sessionId_word_language: {
          sessionId: input.sessionId,
          word: input.word,
          language: input.language,
        },
      },
      create: {
        sessionId: input.sessionId,
        word: input.word,
        language: input.language,
        sentence: input.sentence,
        source: input.source ?? null,
      },
      update: {
        sentence: input.sentence,
        source: input.source ?? null,
        // 再次遇到同一个词说明又用上了，复习时应该排在前面
        createdAt: new Date(),
      },
    });

    return toRecord(row);
  }

  async list(sessionId: string, limit: number): Promise<VocabRecord[]> {
    const rows = await this.prisma.client.vocabEntry.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.map(toRecord);
  }
}