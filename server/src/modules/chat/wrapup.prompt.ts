import type { LlmMessage } from '../llm/llm.types.js';
import type { ChatTurn, SessionScenario } from '../session/session.types.js';

/**
 * 练习小结的提示词。
 * 只读历史出一段简短复盘：练了什么、一两个薄弱点、一条下一步建议；
 * 不纠错、不展开讲解，也不写回会话历史。
 */
export function buildWrapupMessages(
  turns: ChatTurn[],
  language: string,
  scenario: SessionScenario | null,
): LlmMessage[] {
  const scenarioLine = scenario
    ? `The role-play scenario was: ${scenario.title} — ${scenario.situation}.`
    : 'The session was free conversation.';
  const history = turns
    .slice(-12)
    .map((turn) => `${turn.role === 'user' ? 'Learner' : 'Buddy'}: ${turn.content}`)
    .join('\n');

  return [
    {
      role: 'system',
      content: `You are a speaking coach writing a short wrap-up for a practice session.
Rules:
- Summarize what was practised, name one or two weak spots the learner showed, and give one concrete next-step suggestion.
- Keep it to 3 short sentences. Write in the learner's practice language (${language}).
- Do not correct every mistake here; do not add tool talk, quotes, or markdown.
${scenarioLine}`,
    },
    { role: 'user', content: history || '(no history yet)' },
  ];
}
