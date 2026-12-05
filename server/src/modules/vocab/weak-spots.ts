import type { ReviewStatus, VocabRecord } from './vocab.types.js';

/** 掌握度越靠前越薄弱，排序时先排 */
const STATUS_RANK: Record<ReviewStatus, number> = {
  new: 0,
  reviewing: 1,
  mastered: 2,
};

/**
 * 从生词本里挑出最该留意的不熟词条。
 *
 * 已掌握的不进清单；其余按「越新越薄弱、复习次数越少越薄弱」排序，取前几条。
 * 纯函数，不碰存储，方便离线断言。纠错类别画像（时态/冠词/介词等）需要模型回
 * 结构化标签后再聚合，这里只聚合掌握度这条已有信号。
 */
export function pickWeakWords(records: VocabRecord[], limit = 3): VocabRecord[] {
  return records
    .filter((record) => record.status !== 'mastered')
    .sort(
      (a, b) =>
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        a.reviewCount - b.reviewCount,
    )
    .slice(0, limit);
}
