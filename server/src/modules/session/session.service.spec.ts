import { MemorySessionStore } from './memory-session.store.js';
import { SessionService } from './session.service.js';

function buildService(): SessionService {
  return new SessionService(new MemorySessionStore());
}

describe('SessionService', () => {
  it('没有 id 时创建新会话', async () => {
    const service = buildService();
    const session = await service.getOrCreate();
    expect(session.id).toBeTruthy();
    expect(session.turns).toEqual([]);
    expect(session.material.text).toBeNull();
  });

  it('传入已有 id 时复用同一个会话', async () => {
    const service = buildService();
    const first = await service.getOrCreate();
    const second = await service.getOrCreate(first.id);
    expect(second.id).toBe(first.id);
  });

  it('传入服务端不认识的 id 时按这个 id 建一个空会话', async () => {
    const service = buildService();
    const session = await service.getOrCreate('client-kept-id');
    expect(session.id).toBe('client-kept-id');
    expect(session.turns).toEqual([]);
  });

  it('追加对话并保留顺序', async () => {
    const service = buildService();
    const session = await service.create();
    await service.appendTurn(session.id, 'user', 'Hello');
    await service.appendTurn(session.id, 'assistant', 'Hi there');

    const turns = (await service.find(session.id))?.turns ?? [];
    expect(turns.map((turn) => turn.role)).toEqual(['user', 'assistant']);
    expect(turns[0].content).toBe('Hello');
  });

  it('超过 40 条上限时丢弃最早的消息（截断在服务层）', async () => {
    const service = buildService();
    const session = await service.create();
    for (let index = 0; index < 50; index += 1) {
      await service.appendTurn(session.id, 'user', `turn-${index}`);
    }

    const turns = (await service.find(session.id))?.turns ?? [];
    expect(turns.length).toBe(40);
    expect(turns[0].content).toBe('turn-10');
  });

  it('设置与清空材料互不影响对话历史', async () => {
    const service = buildService();
    const session = await service.create();
    await service.setMaterial(session.id, {
      name: 'coffee.txt',
      kind: '.txt',
      text: 'Coffee shop dialogue',
      uploadedAt: Date.now(),
    });
    await service.appendTurn(session.id, 'user', 'Hi');

    expect((await service.find(session.id))?.material.text).toBe('Coffee shop dialogue');

    await service.setMaterial(session.id, null);
    expect((await service.find(session.id))?.material.text).toBeNull();
    expect((await service.find(session.id))?.turns.length).toBe(1);
  });

  it('resetTurns 清空对话但保留材料', async () => {
    const service = buildService();
    const session = await service.create();
    await service.setMaterial(session.id, {
      name: 'material.txt',
      kind: '.txt',
      text: 'material',
      uploadedAt: Date.now(),
    });
    await service.appendTurn(session.id, 'user', 'Hi');

    const reset = await service.resetTurns(session.id);
    expect(reset.turns).toEqual([]);
    expect(reset.material.text).toBe('material');
  });
});
