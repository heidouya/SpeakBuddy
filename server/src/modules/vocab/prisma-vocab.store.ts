import type { PrismaService } from '../database/prisma.service.js';
import { nextStatus } from './review.js';
import type {
  ReviewResult,
  ReviewStatus,
  SaveVocabInput,
  VocabRecord,
  VocabStore,
} from './vocab.types.js';

/** 数据库里的一行，字段名与 schema.prisma 对齐 */
interface VocabRow {
  id: string;
  sessionId: string;
  word: string;
  language: string;
  sentence: string;
  source: string | null;
  createdAt: Date;
  status: string;
  reviewCount: number;
  lastReviewAt: Date | null;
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
    status: row.status as ReviewStatus,
    reviewCount: row.reviewCount,
    lastReviewAt: row.lastReviewAt?.toISOString() ?? null,
  };
}

/**
 * Postgres 版生词本。
 *
 * 去重靠 `vocab_entries` 上的复合唯一约束（session_id + word + language），
 * 保存走 upsert：重复说「记一下 look」不会堆出十条，只会把出处更新成新的那句。
 *
 * 向量列在 schema 里是 `Unsupported("vector(1024)")`——Prisma 不让读写这种列，
 * 所以向量单独走两条原始 SQL：写入是 UPDATE，检索是按 `<=>` 排序。
 */
export class PrismaVocabStore implements VocabStore {
  readonly kind = 'postgres' as const;
  /** 存过向量就能查；库没装 pgvector 时 search 会抛错，由调用方退回按时间取 */
  readonly supportsSemantic = true;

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

    if (input.embedding?.length) {
      // 维度不对就算了：写进去只会让这一列变成脏数据，宁可这条词条只能按时间被取到
      try {
        await this.prisma.client.$executeRaw`
          UPDATE vocab_entries
          SET embedding = ${toVectorLiteral(input.embedding)}::vector
          WHERE id = ${row.id}
        `;
      } catch {
        // 库没装 pgvector（或维度与列定义不一致）时 update 会失败，不影响词条本身
      }
    }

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

  async search(sessionId: string, embedding: number[], limit: number): Promise<VocabRecord[]> {
    const vector = toVectorLiteral(embedding);
    // 只取存过向量的行：没存过的词条跟「话题有多相关」无从比较
    const rows = await this.prisma.client.$queryRaw<VocabRow[]>`
      SELECT id,
             session_id AS "sessionId",
             word,
             language,
             sentence,
             source,
             created_at AS "createdAt",
             status,
             review_count AS "reviewCount",
             last_review_at AS "lastReviewAt"
      FROM vocab_entries
      WHERE session_id = ${sessionId} AND embedding IS NOT NULL
      ORDER BY embedding <=> ${vector}::vector
      LIMIT ${limit}
    `;

    return rows.map(toRecord);
  }

  async markReviewed(
    sessionId: string,
    word: string,
    language: string,
    result: ReviewResult,
  ): Promise<VocabRecord | null> {
    const existing = await this.prisma.client.vocabEntry.findUnique({
      where: { sessionId_word_language: { sessionId, word, language } },
    });
    if (!existing) {
      return null;
    }

    const row = await this.prisma.client.vocabEntry.update({
      where: { id: existing.id },
      data: {
        status: nextStatus(existing.status as ReviewStatus, result),
        reviewCount: { increment: 1 },
        lastReviewAt: new Date(),
      },
    });
    return toRecord(row);
  }
}

/** pgvector 的字面量格式：`[0.1,0.2,…]`。用字符串拼是唯一办法，参数化会把列表当数组 */
function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(',')}]`;
}