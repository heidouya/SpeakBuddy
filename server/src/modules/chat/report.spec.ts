import { describe, expect, it } from 'vitest';
import { buildReport } from './report.js';
import type { ChatSession } from '../session/session.types.js';

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 's1',
    createdAt: 0,
    updatedAt: 0,
    material: { name: null, kind: null, text: null, uploadedAt: null },
    summary: null,
    summaryUpTo: null,
    scenario: null,
    turns: [],
    ...overrides,
  };
}

describe('buildReport', () => {
  it('统计轮次、工具分布与结局分布', () => {
    const report = buildReport(
      session({
        turns: [
          { role: 'user', content: 'Hi', createdAt: 1 },
          {
            role: 'assistant',
            content: 'Hello',
            createdAt: 2,
            toolCalls: [
              { step: 1, name: 'lookup_word', outcome: 'ok', ms: 120, phase: 'idle', args: { word: 'look' } },
              { step: 2, name: 'save_vocab', outcome: 'ok', ms: 80, phase: 'idle', args: { word: 'look' } },
            ],
          },
          { role: 'user', content: 'Thanks', createdAt: 3 },
          { role: 'assistant', content: 'Bye', createdAt: 4 },
        ],
      }),
      ['look'],
    );

    expect(report.turns).toEqual({ user: 2, assistant: 2, total: 4 });
    expect(report.tools.total).toBe(2);
    expect(report.tools.byTool).toEqual({ lookup_word: 1, save_vocab: 1 });
    expect(report.tools.byOutcome).toEqual({ ok: 2 });
    expect(report.weakWords).toEqual(['look']);
    expect(report.scenario).toBeNull();
  });

  it('带上当前情景标题，空会话工具分布为空', () => {
    const report = buildReport(
      session({
        scenario: {
          id: 'cafe',
          title: 'Ordering coffee',
          situation: '…',
          learnerRole: 'Customer',
          buddyRole: 'Barista',
          goal: '…',
        },
      }),
      [],
    );

    expect(report.scenario).toEqual({ title: 'Ordering coffee' });
    expect(report.tools).toEqual({ total: 0, byTool: {}, byOutcome: {} });
  });
});
