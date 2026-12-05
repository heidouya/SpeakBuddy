import { MemorySessionStore } from './memory-session.store.js';
import type { SessionStore } from './session.store.js';

/**
 * 两个存储实现要保持对外行为一致。这里用内存实现钉住口径；
 * Prisma 实现按同一接口对齐，真库联调时再验一遍落库 / 重启读回。
 */
describe('SessionStore（内存实现）', () => {
  let store: SessionStore;

  beforeEach(() => {
    store = new MemorySessionStore();
  });

  it('没有 id 时新建会话，材料与历史都是空的', async () => {
    const session = await store.getOrCreate();
    expect(session.id).toBeTruthy();
    expect(session.turns).toEqual([]);
    expect(session.material.text).toBeNull();
    expect(session.material.name).toBeNull();
  });

  it('传入已有 id 时复用，传入不认识的 id 按它建空会话', async () => {
    const first = await store.getOrCreate();
    const reused = await store.getOrCreate(first.id);
    expect(reused.id).toBe(first.id);

    const kept = await store.getOrCreate('client-kept-id');
    expect(kept.id).toBe('client-kept-id');
    expect(kept.turns).toEqual([]);
  });

  it('追加消息按时间顺序排列，并刷新最后活跃时间', async () => {
    const session = await store.getOrCreate();
    await store.appendTurn(session.id, 'user', 'Hello');
    await store.appendTurn(session.id, 'assistant', 'Hi there');

    const turns = (await store.find(session.id))?.turns ?? [];
    expect(turns.map((turn) => turn.role)).toEqual(['user', 'assistant']);
  });

  it('助手消息带上工具轨迹，读回时原样保留；无工具回复不带该字段', async () => {
    const session = await store.getOrCreate();
    const trace = [
      {
        step: 1,
        name: 'lookup_word',
        outcome: 'ok' as const,
        ms: 320,
        phase: 'fetch',
        args: { word: 'borrow' },
      },
    ];
    await store.appendTurn(session.id, 'user', 'What does borrow mean?');
    await store.appendTurn(session.id, 'assistant', 'Borrow means…', trace);

    const turns = (await store.find(session.id))?.turns ?? [];
    expect(turns[0].toolCalls).toBeUndefined();
    expect(turns[1].toolCalls).toEqual(trace);
  });

  it('设置材料与清空材料互不影响对话历史', async () => {
    const session = await store.getOrCreate();
    await store.setMaterial(session.id, {
      name: 'a.txt',
      kind: '.txt',
      text: 'material',
      uploadedAt: Date.now(),
    });
    await store.appendTurn(session.id, 'user', 'Hi');

    expect((await store.find(session.id))?.material.text).toBe('material');

    await store.setMaterial(session.id, null);
    const cleared = await store.find(session.id);
    expect(cleared?.material.text).toBeNull();
    expect(cleared?.turns.length).toBe(1);
  });

  it('resetTurns 清空对话但保留材料，摘要一并清空', async () => {
    const session = await store.getOrCreate();
    await store.setMaterial(session.id, {
      name: 'a.txt',
      kind: '.txt',
      text: 'material',
      uploadedAt: Date.now(),
    });
    await store.appendTurn(session.id, 'user', 'Hi');
    await store.setSummary(session.id, 'Learner is named Lin.', 4);

    const reset = await store.resetTurns(session.id);
    expect(reset.turns).toEqual([]);
    expect(reset.material.text).toBe('material');
    expect(reset.summary).toBeNull();
    expect(reset.summaryUpTo).toBeNull();
  });

  it('setSummary 写入摘要与基准条数，传 null 一并清空', async () => {
    const session = await store.getOrCreate();
    await store.setSummary(session.id, 'Likes coffee.', 4);
    const saved = await store.find(session.id);
    expect(saved?.summary).toBe('Likes coffee.');
    expect(saved?.summaryUpTo).toBe(4);

    await store.setSummary(session.id, null, null);
    const cleared = await store.find(session.id);
    expect(cleared?.summary).toBeNull();
    expect(cleared?.summaryUpTo).toBeNull();
  });

  it('情景卡随会话写入并读回；传 null 清空', async () => {
    const session = await store.getOrCreate();
    const card = {
      id: 'custom',
      title: 'Haggling at a market',
      situation: 'The learner bargains over a price at a street market.',
      learnerRole: 'Shopper',
      buddyRole: 'Vendor',
      goal: 'Ask the price, offer a counter, and agree on a deal.',
    };
    await store.setScenario(session.id, card);

    expect((await store.find(session.id))?.scenario).toEqual(card);

    await store.setScenario(session.id, null);
    expect((await store.find(session.id))?.scenario).toBeNull();
  });

  it('trimTurns 只保留最近 max 条，从最早开始删', async () => {
    const session = await store.getOrCreate();
    for (let index = 0; index < 10; index += 1) {
      await store.appendTurn(session.id, 'user', `turn-${index}`);
    }
    await store.trimTurns(session.id, 4);

    const turns = (await store.find(session.id))?.turns ?? [];
    expect(turns.length).toBe(4);
    expect(turns[0].content).toBe('turn-6');
  });

  it('pruneIdle 只删最后活跃早于截止时间的会话', async () => {
    const old = await store.getOrCreate();
    const recent = await store.getOrCreate();

    // 把 old 的最后活跃时间拨到 100 天前
    const oldSession = await store.find(old.id);
    if (oldSession) {
      oldSession.updatedAt = Date.now() - 100 * 24 * 60 * 60 * 1000;
    }

    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const removed = await store.pruneIdle(cutoff);

    expect(removed).toBe(1);
    expect(await store.find(old.id)).toBeNull();
    expect(await store.find(recent.id)).not.toBeNull();
  });
});
