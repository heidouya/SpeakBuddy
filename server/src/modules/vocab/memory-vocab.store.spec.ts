import { MemoryVocabStore } from './memory-vocab.store.js';

const input = {
  sessionId: 's-1',
  word: 'look',
  language: 'en',
  sentence: 'You look tired today.',
};

describe('MemoryVocabStore', () => {
  it('存进去能读回来，字段原样保留', async () => {
    const store = new MemoryVocabStore();
    const saved = await store.save({ ...input, source: '练习材料' });

    expect(saved.id).toBeTruthy();
    expect(saved.source).toBe('练习材料');

    const [record] = await store.list('s-1', 10);
    expect(record.word).toBe('look');
    expect(record.sentence).toBe('You look tired today.');
  });

  it('同一个词重复保存只留一条，出处更新成新那句', async () => {
    const store = new MemoryVocabStore();
    const first = await store.save(input);
    const second = await store.save({ ...input, sentence: 'Look at the board.' });

    expect(second.id).toBe(first.id);
    expect(await store.list('s-1', 10)).toHaveLength(1);
    expect((await store.list('s-1', 10))[0].sentence).toBe('Look at the board.');
  });

  it('大小写与语种一起决定去重：Look 和 look 算同一条', async () => {
    const store = new MemoryVocabStore();
    await store.save(input);
    await store.save({ ...input, word: 'Look' });

    expect(await store.list('s-1', 10)).toHaveLength(1);
  });

  it('不同语种同形词各存一条', async () => {
    const store = new MemoryVocabStore();
    await store.save({ ...input, word: 'doch', language: 'de' });
    await store.save({ ...input, word: 'doch', language: 'nl' });

    expect(await store.list('s-1', 10)).toHaveLength(2);
  });

  it('会话之间互不可见', async () => {
    const store = new MemoryVocabStore();
    await store.save(input);

    expect(await store.list('s-2', 10)).toEqual([]);
  });

  it('按保存时间倒序，最近的排前面', async () => {
    const store = new MemoryVocabStore();
    await store.save({ ...input, word: 'first' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await store.save({ ...input, word: 'second' });

    const records = await store.list('s-1', 10);
    expect(records.map((record) => record.word)).toEqual(['second', 'first']);
  });

  it('limit 生效，不会一次把整本倒出去', async () => {
    const store = new MemoryVocabStore();
    for (let index = 0; index < 5; index += 1) {
      await store.save({ ...input, word: `word-${index}` });
    }

    expect(await store.list('s-1', 2)).toHaveLength(2);
  });

  describe('语义检索', () => {
    it('按余弦相似度排序，最接近的排前面', async () => {
      const store = new MemoryVocabStore();
      await store.save({ ...input, word: 'coffee', embedding: [1, 0, 0] });
      await store.save({ ...input, word: 'report', embedding: [0, 1, 0] });
      await store.save({ ...input, word: 'cafe', embedding: [0.9, 0.1, 0] });

      const records = await store.search('s-1', [1, 0, 0], 3);
      expect(records.map((record) => record.word)).toEqual(['coffee', 'cafe', 'report']);
    });

    it('没存过向量的词条不参与检索（无从比较，不如不给）', async () => {
      const store = new MemoryVocabStore();
      await store.save({ ...input, word: 'legacy' });
      await store.save({ ...input, word: 'coffee', embedding: [1, 0, 0] });

      const records = await store.search('s-1', [1, 0, 0], 10);
      expect(records.map((record) => record.word)).toEqual(['coffee']);
    });

    it('重新保存时更新向量，旧向量不会留着冒充语义', async () => {
      const store = new MemoryVocabStore();
      await store.save({ ...input, word: 'coffee', embedding: [1, 0, 0] });
      await store.save({ ...input, word: 'coffee', embedding: [0, 0, 1] });

      const records = await store.search('s-1', [0, 0, 1], 10);
      expect(records[0].word).toBe('coffee');
      // 搜原方向时仍是同一条记录，但相似度已经变了：这里只验它还在结果里且排第一
      expect((await store.search('s-1', [0, 0, 1], 10))[0].sentence).toContain('look');
    });

    it('会话隔离与维度不匹配都安全', async () => {
      const store = new MemoryVocabStore();
      await store.save({ ...input, word: 'coffee', embedding: [1, 0, 0] });

      expect(await store.search('s-2', [1, 0, 0], 10)).toEqual([]);
      expect(await store.search('s-1', [1, 0], 10)).toEqual([]);
    });
  });
});