import type { ReviewResult, ReviewStatus } from './vocab.types.js';

/**
 * 掌握度状态机：known 升一档（new → reviewing → mastered），
 * unknown 降一档（mastered → reviewing），unsure 原地不动。
 * 两个存储实现共用这一份口径，避免内存版和 Postgres 版各推各的。
 */
export function nextStatus(status: ReviewStatus, result: ReviewResult): ReviewStatus {
  if (result === 'unsure') {
    return status;
  }
  if (result === 'known') {
    return status === 'new' ? 'reviewing' : 'mastered';
  }
  return status === 'mastered' ? 'reviewing' : status;
}
