import { describe, expect, it } from 'vitest';
import { pickWeakWords } from './weak-spots.js';
import type { VocabRecord } from './vocab.types.js';

function record(
  word: string,
  status: VocabRecord['status'],
  reviewCount = 0,
): VocabRecord {
  return {
    id: word,
    sessionId: 's1',
    word,
    language: 'en',
    sentence: `I ${word} it.`,
    source: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    status,
    reviewCount,
    lastReviewAt: null,
  };
}

describe('pickWeakWords', () => {
  it('排除已掌握的词条', () => {
    const picked = pickWeakWords([record('mastered', 'mastered'), record('new', 'new')]);
    expect(picked.map((item) => item.word)).toEqual(['new']);
  });

  it('越新越薄弱、复习次数越少越靠前', () => {
    const records = [
      record('reviewed-once', 'reviewing', 3),
      record('fresh', 'new'),
      record('reviewed-zero', 'reviewing', 0),
    ];
    expect(pickWeakWords(records).map((item) => item.word)).toEqual([
      'fresh',
      'reviewed-zero',
      'reviewed-once',
    ]);
  });

  it('按 limit 截断，空清单返回空数组', () => {
    const records = [record('a', 'new'), record('b', 'new'), record('c', 'reviewing')];
    expect(pickWeakWords(records, 2).map((item) => item.word)).toEqual(['a', 'b']);
    expect(pickWeakWords([])).toEqual([]);
  });
});
