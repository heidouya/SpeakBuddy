import { SessionService } from './session.service.js';

describe('SessionService', () => {
  let service: SessionService;

  beforeEach(() => {
    service = new SessionService();
  });

  it('没有 id 时创建新会话', () => {
    const session = service.getOrCreate();
    expect(session.id).toBeTruthy();
    expect(session.turns).toEqual([]);
    expect(session.material).toBeNull();
  });

  it('传入已有 id 时复用同一个会话', () => {
    const first = service.getOrCreate();
    const second = service.getOrCreate(first.id);
    expect(second.id).toBe(first.id);
    expect(service.size).toBe(1);
  });

  it('传入服务端不认识的 id 时按这个 id 建一个空会话', () => {
    // 刷新页面后客户端会带着上次的 id 回来；按它建会话，生词本才找得回来
    const session = service.getOrCreate('client-kept-id');
    expect(session.id).toBe('client-kept-id');
    expect(session.turns).toEqual([]);
    expect(service.size).toBe(1);
  });

  it('追加对话并保留顺序', () => {
    const session = service.create();
    service.appendTurn(session.id, 'user', 'Hello');
    service.appendTurn(session.id, 'assistant', 'Hi there');

    const turns = service.find(session.id)?.turns ?? [];
    expect(turns.map((turn) => turn.role)).toEqual(['user', 'assistant']);
    expect(turns[0].content).toBe('Hello');
  });

  it('超过上限时丢弃最早的消息', () => {
    const session = service.create();
    for (let index = 0; index < 50; index += 1) {
      service.appendTurn(session.id, 'user', `turn-${index}`);
    }

    const turns = service.find(session.id)?.turns ?? [];
    expect(turns.length).toBe(40);
    expect(turns[0].content).toBe('turn-10');
  });

  it('设置与清空材料互不影响对话历史', () => {
    const session = service.create();
    service.setMaterial(session.id, 'Coffee shop dialogue');
    service.appendTurn(session.id, 'user', 'Hi');

    expect(service.find(session.id)?.material).toBe('Coffee shop dialogue');

    service.setMaterial(session.id, null);
    expect(service.find(session.id)?.material).toBeNull();
    expect(service.find(session.id)?.turns.length).toBe(1);
  });

  it('resetTurns 清空对话但保留材料', () => {
    const session = service.create();
    service.setMaterial(session.id, 'material');
    service.appendTurn(session.id, 'user', 'Hi');

    const reset = service.resetTurns(session.id);
    expect(reset.turns).toEqual([]);
    expect(reset.material).toBe('material');
  });
});