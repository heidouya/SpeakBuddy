import { MemoryVocabStore } from '../vocab/memory-vocab.store.js';
import { ListVocabTool } from './list-vocab.tool.js';
import { SaveVocabTool } from './save-vocab.tool.js';
import type { ToolContext } from './tools.types.js';

const context: ToolContext = { language: 'en', sessionId: 's-1' };

function create(): { save: SaveVocabTool; list: ListVocabTool; store: MemoryVocabStore } {
  const store = new MemoryVocabStore();
  return { save: new SaveVocabTool(store), list: new ListVocabTool(store), store };
}

describe('save_vocab', () => {
  it('词和出处都给了就存，回填 compact JSON', async () => {
    const { save, store } = create();

    const result = await save.execute(
      { word: 'look', sentence: 'You look tired today.' },
      context,
    );

    expect(result.outcome).toBe('ok');
    const payload = JSON.parse(result.content) as { saved: boolean; word: string };
    expect(payload.saved).toBe(true);
    expect(payload.word).toBe('look');
    expect(await store.list('s-1', 10)).toHaveLength(1);
  });

  it('缺出处句子不硬存，让模型补齐', async () => {
    const { save, store } = create();

    const result = await save.execute({ word: 'look' }, context);

    expect(result.outcome).toBe('miss');
    expect(result.content).toContain('sentence');
    expect(await store.list('s-1', 10)).toHaveLength(0);
  });

  it('没给词也不存', async () => {
    const { save } = create();

    const result = await save.execute({ sentence: 'You look tired.' }, context);

    expect(result.outcome).toBe('miss');
    expect(JSON.parse(result.content)).toMatchObject({ saved: false });
  });

  it('超长的词与句子被截断，不会把一整段话塞进库里', async () => {
    const { save, store } = create();

    await save.execute({ word: 'x'.repeat(200), sentence: 'y'.repeat(900) }, context);

    const [record] = await store.list('s-1', 10);
    expect(record.word).toHaveLength(60);
    expect(record.sentence).toHaveLength(400);
  });

  it('非字符串参数当没给处理，不抛错', async () => {
    const { save } = create();

    const result = await save.execute({ word: 123 }, context);

    expect(result.outcome).toBe('miss');
  });
});

describe('list_vocab', () => {
  it('空生词本返回 count 0 和提示，不是异常', async () => {
    const { list } = create();

    const result = await list.execute({}, context);

    expect(result.outcome).toBe('miss');
    expect(JSON.parse(result.content)).toMatchObject({ count: 0 });
  });

  it('存过之后能读出来，按时间倒序', async () => {
    const { save, list } = create();
    await save.execute({ word: 'look', sentence: 'You look tired.' }, context);
    await save.execute({ word: 'borrow', sentence: 'Can I borrow your pen?' }, context);

    const result = await list.execute({}, context);
    const payload = JSON.parse(result.content) as {
      count: number;
      entries: Array<{ word: string; sentence: string }>;
    };

    expect(payload.count).toBe(2);
    expect(payload.entries.map((entry) => entry.word)).toEqual(['borrow', 'look']);
  });

  it('limit 非法时收到默认值，过大时收到上限', async () => {
    const { save, list } = create();
    for (let index = 0; index < 3; index += 1) {
      await save.execute({ word: `w${index}`, sentence: `sentence ${index}` }, context);
    }

    expect(JSON.parse((await list.execute({ limit: 'abc' }, context)).content).count).toBe(3);
    expect(JSON.parse((await list.execute({ limit: 0 }, context)).content).count).toBe(1);
    expect(JSON.parse((await list.execute({ limit: 999 }, context)).content).count).toBe(3);
  });

  it('长句子截断到 160 字符，省 token', async () => {
    const { save, list } = create();
    await save.execute({ word: 'long', sentence: 'z'.repeat(300) }, context);

    const payload = JSON.parse((await list.execute({}, context)).content) as {
      entries: Array<{ sentence: string }>;
    };
    expect(payload.entries[0].sentence).toHaveLength(160);
  });

  it('只读当前会话的生词', async () => {
    const { save, list } = create();
    await save.execute({ word: 'look', sentence: 'You look tired.' }, context);

    const other = await list.execute({}, { ...context, sessionId: 's-2' });
    expect(JSON.parse(other.content)).toMatchObject({ count: 0 });
  });
});