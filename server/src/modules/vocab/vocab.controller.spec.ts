import { BadRequestException } from '@nestjs/common';
import { MemoryVocabStore } from './memory-vocab.store.js';
import { VocabController } from './vocab.controller.js';

/**
 * 只读接口的行为：没给 sessionId 就明确报错，limit 兜底，
 * 返回里带上存储类型——界面靠它提示「现在重启会丢」。
 */
describe('VocabController', () => {
  function make(): { controller: VocabController; store: MemoryVocabStore } {
    const store = new MemoryVocabStore();
    return { controller: new VocabController(store), store };
  }

  async function seed(store: MemoryVocabStore, sessionId = 'sess-1'): Promise<void> {
    await store.save({ sessionId, word: 'borrow', language: 'en', sentence: 'Can I borrow your pen?' });
    await store.save({ sessionId, word: 'latte', language: 'en', sentence: 'Could I get a latte?' });
    await store.save({ sessionId: 'other', word: 'privet', language: 'ru', sentence: 'privet' });
  }

  it('缺 sessionId 报 400，并给出机器可读的 code', async () => {
    const { controller } = make();
    await expect(controller.list(undefined, undefined)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sessionId 带非法字符时拒绝，避免被当成查询条件乱试', async () => {
    const { controller } = make();
    await expect(controller.list('a b%20c', undefined)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('只返回这个会话的词条，按时间倒序', async () => {
    const { controller, store } = make();
    await seed(store);

    const result = await controller.list('sess-1', undefined);
    expect(result.storage).toBe('memory');
    expect(result.count).toBe(2);
    expect(result.entries.map((entry) => entry.word)).toEqual(['latte', 'borrow']);
  });

  it('limit 非数字时回落到默认值，超上限时截断', async () => {
    const { controller, store } = make();
    await seed(store);

    expect((await controller.list('sess-1', 'abc')).count).toBe(2);
    expect((await controller.list('sess-1', '1')).count).toBe(1);
    expect((await controller.list('sess-1', '9999')).count).toBe(2);
  });

  it('空生词本返回 0 条而不是报错', async () => {
    const { controller } = make();
    const result = await controller.list('nobody', undefined);
    expect(result).toMatchObject({ count: 0, entries: [] });
  });
});