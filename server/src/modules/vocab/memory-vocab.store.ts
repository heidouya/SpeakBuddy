import { randomUUID } from 'node:crypto';
import { nextStatus } from './review.js';
import type {
  ReviewResult,
  SaveVocabInput,
  VocabRecord,
  VocabStore,
} from './vocab.types.js';

/** 每个会话最多留多少条：内存存储是给本地开发和演示用的，不能无限长 */
const MAX_PER_SESSION = 200;

/**
 * 进程内存版生词本。
 *
 * 用途只有一个：没配 DATABASE_URL 时让功能完整可用（本地跑、演示、单测）。
 * 行为和 Postgres 版保持一致——同词去重、按时间倒序、有条目上限，
 * 这样切换存储时上层看不到差别。
 */
export class MemoryVocabStore implements VocabStore {
  readonly kind = 'memory' as const;
  /** 内存版一定能算余弦：向量就存在进程里，不需要 pgvector */
  readonly supportsSemantic = true;

  private readonly bySession = new Map<string, Map<string, VocabRecord>>();
  /** 词条 id → 向量；单独一张表是为了让 VocabRecord 保持「可以原样返回给前端」的干净形状 */
  private readonly vectors = new Map<string, number[]>();

  async save(input: SaveVocabInput): Promise<VocabRecord> {
    const key = dedupeKey(input.language, input.word);
    const session = this.bySession.get(input.sessionId) ?? new Map<string, VocabRecord>();
    this.bySession.set(input.sessionId, session);

    const existing = session.get(key);
    const record: VocabRecord = {
      id: existing?.id ?? randomUUID(),
      sessionId: input.sessionId,
      word: input.word,
      language: input.language,
      sentence: input.sentence,
      source: input.source ?? null,
      // 重复保存算更新出处，但时间也跟着刷新：复习时最近提到的排在前面
      createdAt: new Date().toISOString(),
      // 再次遇到同一个词不重置掌握度：只刷新出处，保留练过的进度
      status: existing?.status ?? 'new',
      reviewCount: existing?.reviewCount ?? 0,
      lastReviewAt: existing?.lastReviewAt ?? null,
    };

    session.set(key, record);
    if (input.embedding?.length) {
      this.vectors.set(record.id, [...input.embedding]);
    } else {
      // 这次没算出向量，就不能留着旧向量冒充「这条词的语义」——出处句子可能已经换了
      this.vectors.delete(record.id);
    }

    // 超上限就丢最早那条；Map 保持插入顺序，但更新会保留原位置，所以按时间排序后再删
    if (session.size > MAX_PER_SESSION) {
      const oldest = [...session.entries()].sort((a, b) =>
        a[1].createdAt.localeCompare(b[1].createdAt),
      )[0];
      if (oldest) {
        session.delete(oldest[0]);
      }
    }

    return record;
  }

  async list(sessionId: string, limit: number): Promise<VocabRecord[]> {
    const session = this.bySession.get(sessionId);
    if (!session) {
      return [];
    }

    // 时间戳精度只到毫秒，同一毫秒存两条时靠插入顺序兜底：后存的排前面。
    // 不加这个 tie-break，'a' 和 'b' 谁先谁后就取决于 Map 的插入顺序，测试会飘。
    return [...session.values()]
      .map((record, index) => ({ record, index }))
      .sort(
        (a, b) =>
          b.record.createdAt.localeCompare(a.record.createdAt) || b.index - a.index,
      )
      .slice(0, limit)
      .map((item) => item.record);
  }

  async search(sessionId: string, embedding: number[], limit: number): Promise<VocabRecord[]> {
    const session = this.bySession.get(sessionId);
    if (!session) {
      return [];
    }

    return [...session.values()]
      .map((record) => ({ record, score: this.similarity(record.id, embedding) }))
      .filter((item) => item.score !== null)
      .sort((a, b) => (b.score as number) - (a.score as number))
      .slice(0, limit)
      .map((item) => item.record);
  }

  async markReviewed(
    sessionId: string,
    word: string,
    language: string,
    result: ReviewResult,
  ): Promise<VocabRecord | null> {
    const session = this.bySession.get(sessionId);
    if (!session) {
      return null;
    }
    const existing = session.get(dedupeKey(language, word));
    if (!existing) {
      return null;
    }

    const record: VocabRecord = {
      ...existing,
      status: nextStatus(existing.status, result),
      reviewCount: existing.reviewCount + 1,
      lastReviewAt: new Date().toISOString(),
    };
    session.set(dedupeKey(language, word), record);
    return record;
  }

  /** 余弦相似度；没有向量或维度对不上就返回 null，由调用方过滤掉 */
  private similarity(id: string, query: number[]): number | null {
    const vector = this.vectors.get(id);
    if (!vector || vector.length !== query.length) {
      return null;
    }

    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let index = 0; index < vector.length; index += 1) {
      dot += vector[index] * query[index];
      normA += vector[index] * vector[index];
      normB += query[index] * query[index];
    }

    if (normA === 0 || normB === 0) {
      return null;
    }
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}

/** 去重口径与数据库的唯一约束保持一致：同一语种、同一词形算一条 */
export function dedupeKey(language: string, word: string): string {
  return `${language}::${word.trim().toLowerCase()}`;
}