import { describe, expect, it } from 'vitest';
import { safeToolArgs } from './trace.js';

/**
 * trace 下发参数的边界：只放行短词与反馈档位，长句、整包 JSON 都不能漏到前端。
 */
describe('safeToolArgs', () => {
  it('挑出 word 与 result，去掉两端空白', () => {
    expect(safeToolArgs(JSON.stringify({ word: '  borrow ', result: 'known' }))).toEqual({
      word: 'borrow',
      result: 'known',
    });
  });

  it('解析失败或不是对象时返回空对象，不抛错', () => {
    expect(safeToolArgs('{oops')).toEqual({});
    expect(safeToolArgs('[1,2]')).toEqual({});
    expect(safeToolArgs('')).toEqual({});
  });

  it('长词与长结果截断，不把整句或长文本带出去', () => {
    const longWord = 'w'.repeat(60);
    const longResult = 'x'.repeat(30);
    const args = safeToolArgs(JSON.stringify({ word: longWord, result: longResult }));
    expect(args.word).toHaveLength(40);
    expect(args.result).toHaveLength(12);
  });

  it('sentence 等长字段不下发', () => {
    const args = safeToolArgs(
      JSON.stringify({ word: 'borrow', sentence: 'Can I borrow your pen?', source: '材料' }),
    );
    expect(args).toEqual({ word: 'borrow' });
  });

  it('缺字段时只回传存在的那一个', () => {
    expect(safeToolArgs(JSON.stringify({ word: 'latte' }))).toEqual({ word: 'latte' });
    expect(safeToolArgs(JSON.stringify({ result: 'unknown' }))).toEqual({ result: 'unknown' });
  });
});
