import {
  COMPACT_BATCH,
  RECENT_TURNS,
  buildSummaryMessages,
  capSummary,
  shouldCompact,
  splitRecent,
} from './compaction.js';
import type { ChatTurn } from '../session/session.types.js';

function turn(index: number, role: 'user' | 'assistant' = 'user'): ChatTurn {
  return { role, content: `turn-${index}`, createdAt: index };
}

describe('splitRecent', () => {
  it('历史不足窗口时全部进 recent，stale 为空', () => {
    const history = [turn(1), turn(2, 'assistant')];
    const { recent, stale } = splitRecent(history);
    expect(recent).toHaveLength(2);
    expect(stale).toEqual([]);
  });

  it('超出窗口时最近 N 条进 recent，更早的进 stale，顺序保留', () => {
    const history = Array.from({ length: RECENT_TURNS + 5 }, (_, i) => turn(i));
    const { recent, stale } = splitRecent(history);
    expect(recent).toHaveLength(RECENT_TURNS);
    expect(stale).toHaveLength(5);
    expect(recent[0].content).toBe(`turn-${5}`);
    expect(stale[0].content).toBe('turn-0');
  });
});

describe('shouldCompact', () => {
  it('还没有摘要时，旧对话不够一批不触发', () => {
    const history = Array.from({ length: RECENT_TURNS + COMPACT_BATCH - 1 }, (_, i) => turn(i));
    expect(shouldCompact(history, null, null)).toBe(false);
  });

  it('还没有摘要时，旧对话攒够一批才触发', () => {
    const history = Array.from({ length: RECENT_TURNS + COMPACT_BATCH }, (_, i) => turn(i));
    expect(shouldCompact(history, null, null)).toBe(true);
  });

  it('已有摘要时，新增过时对话不够一批不重算', () => {
    const history = Array.from({ length: RECENT_TURNS + COMPACT_BATCH + 2 }, (_, i) => turn(i));
    // 上次摘要已吸收 4 条过时对话，现在只多了 2 条
    expect(shouldCompact(history, 'old summary', COMPACT_BATCH)).toBe(false);
  });

  it('已有摘要时，又攒够一批新过时对话才重算', () => {
    const history = Array.from({ length: RECENT_TURNS + COMPACT_BATCH * 2 }, (_, i) => turn(i));
    expect(shouldCompact(history, 'old summary', COMPACT_BATCH)).toBe(true);
  });

  it('老数据摘要在但没有基准标记时，先按当前条数打底，不立刻重算', () => {
    const history = Array.from({ length: RECENT_TURNS + COMPACT_BATCH }, (_, i) => turn(i));
    expect(shouldCompact(history, 'old summary', null)).toBe(false);
  });
});

describe('capSummary', () => {
  it('短摘要原样返回', () => {
    expect(capSummary('Learner is named Lin.')).toBe('Learner is named Lin.');
  });

  it('超长时在句号处收住，不切半句', () => {
    const long = 'First fact. '.repeat(100);
    const capped = capSummary(long, 120);
    expect(capped.length).toBeLessThanOrEqual(120);
    expect(capped.endsWith('.')).toBe(true);
  });

  it('没有句号时硬截断到上限', () => {
    const capped = capSummary('a'.repeat(200), 80);
    expect(capped).toHaveLength(80);
  });
});

describe('buildSummaryMessages', () => {
  it('没有旧摘要时占位 (none)，旧对话按 Learner/Buddy 标注', () => {
    const stale = [turn(1, 'user'), turn(2, 'assistant')];
    const messages = buildSummaryMessages(null, stale, 'en');

    expect(messages[0]?.role).toBe('system');
    expect(messages[1]?.content).toContain('(none)');
    expect(messages[1]?.content).toContain('Learner: turn-1');
    expect(messages[1]?.content).toContain('Buddy: turn-2');
  });

  it('带上已有摘要并要求合并保留有效事实', () => {
    const messages = buildSummaryMessages('Learner likes coffee.', [turn(3)], 'en');
    expect(messages[1]?.content).toContain('Learner likes coffee.');
  });
});
