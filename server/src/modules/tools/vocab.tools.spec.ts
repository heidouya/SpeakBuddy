import type { EmbeddingService } from '../vocab/embedding.service.js';
import { MemoryVocabStore } from '../vocab/memory-vocab.store.js';
import { ListVocabTool } from './list-vocab.tool.js';
import { MarkReviewedTool } from './mark-reviewed.tool.js';
import { SaveVocabTool } from './save-vocab.tool.js';
import type { ToolContext } from './tools.types.js';

const context: ToolContext = { language: 'en', sessionId: 's-1' };

/** 没配向量服务时的替身：和真实现一样，available=false、embed 返回 null */
const noEmbedder = { available: false, embed: async () => null } as unknown as EmbeddingService;

function create(embedder: EmbeddingService = noEmbedder): {
  save: SaveVocabTool;
  list: ListVocabTool;
  store: MemoryVocabStore;
} {
  const store = new MemoryVocabStore();
  return {
    save: new SaveVocabTool(store, embedder),
    list: new ListVocabTool(store, embedder),
    store,
  };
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

  describe('按话题复习（语义检索）', () => {
    /** 极简替身：含 coffee 的词往一个方向，其余往另一个方向，余弦差距明显 */
    const semanticEmbedder = {
      available: true,
      embed: async (text: string) =>
        /coffee|latte|点咖啡|咖啡/.test(text) ? [1, 0, 0] : [0, 1, 0],
    } as unknown as EmbeddingService;

    it('传 topic 时按相似度挑，而不是按时间', async () => {
      const { save, list } = create(semanticEmbedder);
      await save.execute({ word: 'report', sentence: 'I need to write the report.' }, context);
      await save.execute({ word: 'latte', sentence: 'Could I get a latte?' }, context);

      const result = await list.execute({ topic: '点咖啡' }, context);
      const payload = JSON.parse(result.content) as {
        matchedBy: string;
        entries: Array<{ word: string }>;
      };

      expect(payload.matchedBy).toBe('topic');
      expect(payload.entries[0].word).toBe('latte');
      expect(payload.entries.map((entry) => entry.word)).toContain('report');
    });

    it('词条没嵌过向量时平静退回按时间取，并说明原因', async () => {
      const { list } = create(semanticEmbedder);
      const store = new MemoryVocabStore();
      // 绕过 save_vocab 直接写入，模拟「配向量服务之前存的词」
      await store.save({
        sessionId: 's-1',
        word: 'legacy',
        language: 'en',
        sentence: 'Saved before embeddings existed.',
      });
      const tool = new ListVocabTool(store, semanticEmbedder);

      const payload = JSON.parse((await tool.execute({ topic: '点咖啡' }, context)).content) as {
        matchedBy: string;
        topicNote?: string;
        count: number;
      };

      expect(payload.matchedBy).toBe('recent');
      expect(payload.topicNote).toContain('没能按话题挑');
      expect(payload.count).toBe(1);
      expect(await list.execute({}, context)).toBeTruthy();
    });

    it('没配向量服务时忽略 topic，退回按时间取', async () => {
      const { save, list } = create();
      await save.execute({ word: 'look', sentence: 'You look tired.' }, context);

      const payload = JSON.parse((await list.execute({ topic: '随便' }, context)).content) as {
        matchedBy: string;
      };
      expect(payload.matchedBy).toBe('recent');
    });

    it('检索本身炸了（比如库没装 pgvector）也只是退回按时间取', async () => {
      const store = new MemoryVocabStore();
      await store.save({
        sessionId: 's-1',
        word: 'look',
        language: 'en',
        sentence: 'You look tired.',
        embedding: [1, 0, 0],
      });
      const brokenStore = Object.create(store) as MemoryVocabStore;
      Object.defineProperty(brokenStore, 'search', {
        value: async () => {
          throw new Error('operator does not exist: vector <=> text');
        },
      });

      const tool = new ListVocabTool(brokenStore, semanticEmbedder);
      const payload = JSON.parse((await tool.execute({ topic: '点咖啡' }, context)).content) as {
        matchedBy: string;
        topicNote?: string;
        count: number;
      };

      expect(payload.matchedBy).toBe('recent');
      expect(payload.topicNote).toContain('没能按话题挑');
      expect(payload.count).toBe(1);
    });
  });
});

describe('mark_reviewed', () => {
  function setup() {
    const store = new MemoryVocabStore();
    const save = new SaveVocabTool(store, noEmbedder);
    const mark = new MarkReviewedTool(store);
    return { store, save, mark };
  }

  it('认得就把词推进到 reviewing，回填状态与次数', async () => {
    const { save, mark } = setup();
    await save.execute({ word: 'look', sentence: 'You look tired.' }, context);

    const result = await mark.execute({ word: 'look', result: 'known' }, context);

    expect(result.outcome).toBe('ok');
    const payload = JSON.parse(result.content) as {
      recorded: boolean;
      status: string;
      reviewCount: number;
    };
    expect(payload.recorded).toBe(true);
    expect(payload.status).toBe('reviewing');
    expect(payload.reviewCount).toBe(1);
  });

  it('词不在生词本里算 miss，不编复习记录', async () => {
    const { mark } = setup();

    const result = await mark.execute({ word: 'ghost', result: 'known' }, context);

    expect(result.outcome).toBe('miss');
    expect(JSON.parse(result.content)).toMatchObject({ recorded: false });
  });

  it('result 非法或缺失时回填说明，不写库', async () => {
    const { save, mark, store } = setup();
    await save.execute({ word: 'look', sentence: 'You look tired.' }, context);

    expect((await mark.execute({ word: 'look' }, context)).outcome).toBe('miss');
    expect((await mark.execute({ word: 'look', result: 'maybe' }, context)).outcome).toBe('miss');
    expect((await store.list('s-1', 10))[0].reviewCount).toBe(0);
  });

  it('list_vocab 把掌握度一起带回来', async () => {
    const { save, store, mark } = setup();
    const list = new ListVocabTool(store, noEmbedder);
    await save.execute({ word: 'look', sentence: 'You look tired.' }, context);
    await mark.execute({ word: 'look', result: 'known' }, context);

    const payload = JSON.parse((await list.execute({}, context)).content) as {
      entries: Array<{ status: string; reviewCount: number }>;
    };
    expect(payload.entries[0].status).toBe('reviewing');
    expect(payload.entries[0].reviewCount).toBe(1);
  });
});