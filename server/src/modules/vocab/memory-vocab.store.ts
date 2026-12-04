import { randomUUID } from 'node:crypto';
import type { SaveVocabInput, VocabRecord, VocabStore } from './vocab.types.js';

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

  private readonly bySession = new Map<string, Map<string, VocabRecord>>();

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
    };

    session.set(key, record);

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
}

/** 去重口径与数据库的唯一约束保持一致：同一语种、同一词形算一条 */
export function dedupeKey(language: string, word: string): string {
  return `${language}::${word.trim().toLowerCase()}`;
}