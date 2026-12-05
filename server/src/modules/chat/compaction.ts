import type { LlmMessage } from '../llm/llm.types.js';
import type { ChatTurn } from '../session/session.types.js';
import type { LanguageCode } from './chat.prompt.js';

/** 发给模型的最近原话条数；更早的对话进摘要 */
export const RECENT_TURNS = 12;
/** 攒够多少条新过时对话才重算一次摘要，避免每轮都多一次模型调用 */
export const COMPACT_BATCH = 4;
/** 摘要长度上限，超出截断；摘要只留事实要点，不需要长 */
export const SUMMARY_MAX_CHARS = 600;

/** 把历史切成「最近原话」与「待压缩的旧对话」两段 */
export function splitRecent(
  history: ChatTurn[],
  recentCount: number = RECENT_TURNS,
): { recent: ChatTurn[]; stale: ChatTurn[] } {
  if (history.length <= recentCount) {
    return { recent: [...history], stale: [] };
  }
  return {
    recent: history.slice(-recentCount),
    stale: history.slice(0, history.length - recentCount),
  };
}

/**
 * 旧对话攒够一批才值得重算摘要；否则沿用现有摘要，只滑窗口。
 * 已有摘要时，基准是上次摘要已吸收的过时条数；`summaryUpTo` 为空（老数据）先按当前条数打底，避免落地后立刻重算。
 */
export function shouldCompact(
  history: ChatTurn[],
  existingSummary: string | null,
  summarizedUpTo: number | null,
  recentCount: number = RECENT_TURNS,
  batch: number = COMPACT_BATCH,
): boolean {
  const staleCount = Math.max(0, history.length - recentCount);
  if (!existingSummary) {
    return staleCount >= batch;
  }
  const baseline = summarizedUpTo ?? staleCount;
  return staleCount - baseline >= batch;
}

/** 摘要请求的提示词：合并旧摘要与这批旧对话，只留跨轮事实 */
export function buildSummaryMessages(
  existingSummary: string | null,
  staleTurns: ChatTurn[],
  _language: LanguageCode,
): LlmMessage[] {
  const transcript = staleTurns
    .map((turn) => `${turn.role === 'assistant' ? 'Buddy' : 'Learner'}: ${turn.content}`)
    .join('\n');

  return [
    {
      role: 'system',
      content: `You are compressing a language-practice conversation into a compact running summary for the tutor.
Keep only durable facts: the learner's name or nickname, level, topics and interests, the uploaded material's focus, recurring corrections, and any agreed plan. Ignore greetings, small talk and the tutor's filler.
Write 3-6 short bullet facts in English, no greeting, no markdown headers. If an existing summary is given, keep its still-valid facts and merge in the new turns; do not invent facts that are not in the conversation.`,
    },
    {
      role: 'user',
      content: `Existing summary:\n${existingSummary?.trim() || '(none)'}\n\nOlder conversation turns:\n${transcript}`,
    },
  ];
}

/** 截断摘要到上限；超长时在最后一个句号处收住，避免切在半句中间 */
export function capSummary(text: string, maxChars: number = SUMMARY_MAX_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  const sliced = trimmed.slice(0, maxChars);
  const lastPeriod = Math.max(sliced.lastIndexOf('. '), sliced.lastIndexOf('\n'));
  return (lastPeriod > 0 ? sliced.slice(0, lastPeriod + 1) : sliced).trim();
}
