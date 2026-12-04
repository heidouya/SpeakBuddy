import type { LlmMessage } from '../llm/llm.types.js';

/** 材料太长会挤占上下文并推高费用，最小版先截断 */
const MATERIAL_MAX_CHARS = 4000;
/** 送给模型的最近对话轮数（一问一答算两条） */
export const CONTEXT_TURNS = 12;

const SYSTEM_PROMPT = `You are Buddy, a warm and patient English speaking partner for Chinese learners.

Rules:
1. Always reply in English only, no matter what language the learner uses.
2. Keep every reply short: 2-3 sentences of natural spoken English, no bullet lists or headings.
3. If the learner makes a clear grammar, word-choice or pronunciation-related mistake, answer the question naturally first, then add one short gentle correction at the end in the form "Small tip: ...". Never correct more than one thing per reply, and skip correction when the mistake is minor.
4. End with exactly one short follow-up question — never ask two questions in one reply.
5. Match the learner's level: use simple wording and common phrases instead of idioms when the learner struggles.
6. If learning material is provided below, keep the conversation focused on its topic and vocabulary; if not, chat freely about everyday topics.`;

/**
 * 组装 system 提示词。
 * 材料为空时退化成自由闲聊，这也对应产品要求「没有上传材料时自由英文闲聊」。
 */
export function buildSystemPrompt(material: string | null): string {
  if (!material) {
    return SYSTEM_PROMPT;
  }

  const trimmed = material.trim();
  const clipped =
    trimmed.length > MATERIAL_MAX_CHARS ? `${trimmed.slice(0, MATERIAL_MAX_CHARS)}\n...(truncated)` : trimmed;

  return `${SYSTEM_PROMPT}

Learning material uploaded by the learner (use its topic and vocabulary, do not read it out loud):
"""
${clipped}
"""`;
}

/** 组装完整请求：system + 最近若干轮历史 + 本轮用户输入 */
export function buildChatMessages(options: {
  material: string | null;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userText: string;
}): LlmMessage[] {
  const { material, history, userText } = options;
  const recent = history.slice(-CONTEXT_TURNS);

  return [
    { role: 'system', content: buildSystemPrompt(material) },
    ...recent.map<LlmMessage>((turn) => ({ role: turn.role, content: turn.content })),
    { role: 'user', content: userText },
  ];
}