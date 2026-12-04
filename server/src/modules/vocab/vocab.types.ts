/** 生词本里的一条词条：词、所属语种、遇到它的那句话 */
export interface VocabRecord {
  id: string;
  sessionId: string;
  word: string;
  language: string;
  /** 出处句子，复习时要靠它还原语境 */
  sentence: string;
  /** 出处备注，例如材料名；可空 */
  source: string | null;
  /** ISO 时间串，跨存储实现统一用字符串（内存版不必造 Date） */
  createdAt: string;
}

export interface SaveVocabInput {
  sessionId: string;
  word: string;
  language: string;
  sentence: string;
  source?: string | null;
}

/** GET /api/vocab 的返回：`storage` 让人一眼看出现在存在哪（重启会不会丢） */
export interface VocabListResponse {
  storage: 'postgres' | 'memory';
  count: number;
  entries: VocabRecord[];
}

/**
 * 生词本的存储抽象。
 *
 * 上层（工具）只认这个接口：配了 DATABASE_URL 走 Postgres，没配走进程内存。
 * 换存储时不动工具代码；真要接向量检索，也是在这一层后面加一个实现或加一列。
 */
export interface VocabStore {
  /** 用来在启动日志与指标里说清「现在存在哪」 */
  readonly kind: 'postgres' | 'memory';
  /** 同一个会话里同一个词只留一条，重复保存视为更新出处 */
  save(input: SaveVocabInput): Promise<VocabRecord>;
  /** 按保存时间倒序；limit 由调用方限定，避免一次把整本倒给模型 */
  list(sessionId: string, limit: number): Promise<VocabRecord[]>;
}