import { lookupWord, normalizeWord } from './word-lookup.js';

describe('normalizeWord', () => {
  it('去掉两侧标点与引号，字母转小写', () => {
    expect(normalizeWord('  "Look."  ')).toBe('look');
    expect(normalizeWord('「頑張る」？')).toBe('頑張る');
  });

  it('压掉多余空白，保留词中间的间隔', () => {
    expect(normalizeWord('hang    out')).toBe('hang out');
  });

  it('空串与纯标点归一成空串', () => {
    expect(normalizeWord('   ')).toBe('');
    expect(normalizeWord('?!')).toBe('');
  });
});

describe('lookupWord', () => {
  it('原形能查到释义与例句', () => {
    const result = lookupWord('look');

    expect(result.found).toBe(true);
    expect(result.entry?.language).toBe('en');
    expect(result.entry?.meanings.length).toBeGreaterThan(0);
    expect(result.entry?.examples[0].translation).toBeTruthy();
  });

  it('常见变形也能命中原形', () => {
    expect(lookupWord('looked').entry?.word).toBe('look');
    expect(lookupWord('頑張って').entry?.word).toBe('頑張る');
  });

  it('日语可以按假名查', () => {
    expect(lookupWord('がんばる').entry?.word).toBe('頑張る');
  });

  it('带 to 的不定式也能查', () => {
    expect(lookupWord('to look').entry?.word).toBe('look');
  });

  it('固定搭配按整体查', () => {
    expect(lookupWord('hang out').entry?.word).toBe('hang out');
  });

  it('查不到时明确返回 false，而不是抛错', () => {
    const result = lookupWord('zzzznotaword');

    expect(result.found).toBe(false);
    expect(result.entry).toBeUndefined();
    expect(result.query).toBe('zzzznotaword');
  });

  it('空查询直接判查不到', () => {
    expect(lookupWord('  ').found).toBe(false);
  });
});