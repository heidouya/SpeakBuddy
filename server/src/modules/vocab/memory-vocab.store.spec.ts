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
});