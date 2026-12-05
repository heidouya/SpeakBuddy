/** 掌握度三档：刚存 / 练过 / 已掌握 */
export type ReviewStatus = 'new' | 'reviewing' | 'mastered';
/** 一次复习反馈：认得 / 不熟 / 想不起来 */
export type ReviewResult = 'known' | 'unsure' | 'unknown';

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
  /** 复习掌握度，默认 new */
  status: ReviewStatus;
  /** 复习过几次；每次带反馈的复习都累加 */
  reviewCount: number;
  /** 最近一次复习的 ISO 时间串；没复习过为 null */
  lastReviewAt: string | null;
}

export interface SaveVocabInput {
  sessionId: string;
  word: string;
  language: string;
  sentence: string;
  source?: string | null;
  /** 词的向量；没配向量服务时为 null，这条词条就只能按时间顺序被取到 */
  embedding?: number[] | null;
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
  /**
   * 能不能按语义检索。
   * 内存版总可以（向量存在进程里）；Postgres 版要求库装了 pgvector 且这一列有值。
   */
  readonly supportsSemantic: boolean;
  /** 同一个会话里同一个词只留一条，重复保存视为更新出处 */
  save(input: SaveVocabInput): Promise<VocabRecord>;
  /** 按保存时间倒序；limit 由调用方限定，避免一次把整本倒给模型 */
  list(sessionId: string, limit: number): Promise<VocabRecord[]>;
  /**
   * 按向量相似度找最接近的词条。
   * 没有向量的词条不会出现在结果里——调用方要准备好「可能一条也搜不到」。
   */
  search(sessionId: string, embedding: number[], limit: number): Promise<VocabRecord[]>;
  /**
   * 记录一次复习反馈：按结果推进或回退掌握度、累加次数、记最近复习时间。
   * 词条不存在返回 null；调用方据此告诉模型「这条词没存过」。
   */
  markReviewed(
    sessionId: string,
    word: string,
    language: string,
    result: ReviewResult,
  ): Promise<VocabRecord | null>;
}