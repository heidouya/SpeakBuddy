import { MemorySessionStore } from '../session/memory-session.store.js';
import { SessionService } from '../session/session.service.js';
import type { LlmCredentials, LlmProvider } from '../llm/llm.types.js';
import { ChatService } from './chat.service.js';
import { COMPACT_BATCH, RECENT_TURNS } from './compaction.js';

function makeService(llm: Partial<LlmProvider>): {
  service: ChatService;
  sessions: SessionService;
} {
  const sessions = new SessionService(new MemorySessionStore());
  const tools = { getDefinitions: () => [] } as never;
  const vocab = { list: async () => [] } as never;
  const config = { get: () => '2' } as never;
  const service = new ChatService(sessions, llm as LlmProvider, tools, vocab, config);
  return { service, sessions };
}

async function seedHistory(sessions: SessionService, id: string, count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    const role = i % 2 === 0 ? 'user' : 'assistant';
    await sessions.appendTurn(id, role, `history-${i}`);
  }
}

const SEED_COUNT = RECENT_TURNS + COMPACT_BATCH;

describe('ChatService 上下文摘要', () => {
  it('攒够一批旧对话时合并出新摘要并写回会话', async () => {
    const compressing: string[] = [];
    const llm: Partial<LlmProvider> = {
      async chat(messages) {
        if (messages[0]?.content.includes('compressing')) {
          compressing.push(messages[1]?.content ?? '');
          return 'Merged facts: learner is named Lin.';
        }
        return 'Hi there';
      },
    };
    const { service, sessions } = makeService(llm);
    await seedHistory(sessions, 's1', SEED_COUNT);

    const result = await service.sendMessage({ text: 'Hello', language: 'en', sessionId: 's1' });

    expect(result.reply).toBe('Hi there');
    expect(compressing).toHaveLength(1);
    const saved = await sessions.find('s1');
    expect(saved?.summary).toBe('Merged facts: learner is named Lin.');
    expect(saved?.summaryUpTo).toBe(4);
  });

  it('摘要调用失败时沿用旧摘要，正常回复不受影响', async () => {
    const llm: Partial<LlmProvider> = {
      async chat(messages) {
        if (messages[0]?.content.includes('compressing')) {
          throw new Error('summary boom');
        }
        return 'Still answering';
      },
    };
    const { service, sessions } = makeService(llm);
    await seedHistory(sessions, 's2', SEED_COUNT);
    await sessions.setSummary('s2', 'old summary', 4);

    const result = await service.sendMessage({ text: 'Hello', language: 'en', sessionId: 's2' });

    expect(result.reply).toBe('Still answering');
    const kept = await sessions.find('s2');
    expect(kept?.summary).toBe('old summary');
    expect(kept?.summaryUpTo).toBe(4);
  });

  it('历史没超窗口时不发起摘要调用', async () => {
    let summaryCalls = 0;
    const llm: Partial<LlmProvider> = {
      async chat(messages) {
        if (messages[0]?.content.includes('compressing')) {
          summaryCalls += 1;
        }
        return 'Hi there';
      },
    };
    const { service, sessions } = makeService(llm);
    await seedHistory(sessions, 's3', RECENT_TURNS);

    await service.sendMessage({ text: 'Hello', language: 'en', sessionId: 's3' });

    expect(summaryCalls).toBe(0);
    expect((await sessions.find('s3'))?.summary).toBeNull();
  });
});
