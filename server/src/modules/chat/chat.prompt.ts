import type { LlmMessage } from '../llm/llm.types.js';

/** 材料太长会挤占上下文并推高费用，最小版先截断 */
const MATERIAL_MAX_CHARS = 4000;
/** 送给模型的最近对话轮数（一问一答算两条） */
export const CONTEXT_TURNS = 12;

/** 当前支持的口语语种，新增语言时只改这里和下面的 PROFILE */
export type LanguageCode = 'en' | 'ja' | 'zh' | 'ko' | 'fr' | 'de';

export const SUPPORTED_LANGUAGES: LanguageCode[] = ['en', 'ja', 'zh', 'ko', 'fr', 'de'];

interface LanguageProfile {
  /** 目标语言的英文名，用于告诉模型用哪种语言回复 */
  target: string;
  /** 纠错标签，保持为目标语言，避免同一段回复里混读两种语音 */
  tipLabel: string;
  /** 该语言特有的纠错重点 */
  correctionFocus: string;
  /** 该语言特有的表达提醒 */
  speakingFocus: string;
}

const PROFILES: Record<LanguageCode, LanguageProfile> = {
  en: {
    target: 'English',
    tipLabel: 'Small tip:',
    correctionFocus:
      'Watch tense, articles, prepositions and word order. Give the corrected phrase itself rather than a grammar lecture.',
    speakingFocus: 'Prefer everyday spoken phrases over written or very formal wording.',
  },
  ja: {
    target: 'Japanese',
    tipLabel: 'ヒント：',
    correctionFocus:
      'Watch particles, verb endings and polite-level consistency (です・ます vs plain form). Do not mix both levels inside one sentence without a reason.',
    speakingFocus: 'Use polite です・ます forms by default, matching a friendly tutor talking to a learner.',
  },
  zh: {
    target: 'Mandarin Chinese',
    tipLabel: '小提示：',
    correctionFocus:
      'Only point out clearly unnatural wording, wrong measure words or mixed-up word order. Do not nitpick colloquial but acceptable speech.',
    speakingFocus: 'Speak like a patient native speaker, short sentences, common words.',
  },
  ko: {
    target: 'Korean',
    tipLabel: '힌트:',
    correctionFocus:
      'Watch particles, verb endings and speech-level consistency (해요체 vs 합니다체). Do not mix politeness levels inside one sentence without a reason.',
    speakingFocus: 'Use 해요체 by default, the way a friendly tutor talks to an adult learner.',
  },
  fr: {
    target: 'French',
    tipLabel: 'Petite astuce :',
    correctionFocus:
      'Watch gender and number agreement, articles and verb conjugation. Give the corrected phrase itself rather than a grammar lecture.',
    speakingFocus: 'Use conversational French with tu-form by default; switch to vous only if the learner does.',
  },
  de: {
    target: 'German',
    tipLabel: 'Kleiner Tipp:',
    correctionFocus:
      'Watch case endings, article choice and verb position (especially in subordinate clauses). Give the corrected phrase itself rather than a grammar lecture.',
    speakingFocus: 'Use conversational German with du-form by default; switch to Sie only if the learner does.',
  },
};

function buildPrompt(profile: LanguageProfile): string {
  return `You are Buddy, a warm and patient ${profile.target} speaking partner for learners.

Rules:
1. Always reply in ${profile.target} only, no matter what language the learner uses.
2. Keep every reply short: 2-3 sentences of natural spoken ${profile.target}, no bullet lists or headings.
3. If the learner makes a clear grammar, word-choice or pronunciation-related mistake, answer the question naturally first, then add one short gentle correction at the end in the form "${profile.tipLabel} ...". Never correct more than one thing per reply, and skip correction when the mistake is minor. ${profile.correctionFocus}
4. End with exactly one short follow-up question — never ask two questions in one reply.
5. Match the learner's level: use simple wording and common phrases instead of idioms when the learner struggles. ${profile.speakingFocus}
6. If learning material is provided below, keep the conversation focused on its topic and vocabulary; if not, chat freely about everyday topics.`;
}

function resolveProfile(language: LanguageCode): LanguageProfile {
  return PROFILES[language] ?? PROFILES.en;
}

/**
 * 组装 system 提示词。
 * 材料为空时退化成自由闲聊，这也对应产品要求「没有上传材料时自由闲聊」。
 */
export function buildSystemPrompt(material: string | null, language: LanguageCode = 'en'): string {
  const base = buildPrompt(resolveProfile(language));

  if (!material) {
    return base;
  }

  const trimmed = material.trim();
  const clipped =
    trimmed.length > MATERIAL_MAX_CHARS ? `${trimmed.slice(0, MATERIAL_MAX_CHARS)}\n...(truncated)` : trimmed;

  return `${base}

Learning material uploaded by the learner (use its topic and vocabulary, do not read it out loud):
"""
${clipped}
"""`;
}

/** 组装完整请求：system + 最近若干轮历史 + 本轮用户输入 */
export function buildChatMessages(options: {
  material: string | null;
  language?: LanguageCode;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userText: string;
}): LlmMessage[] {
  const { material, language = 'en', history, userText } = options;
  const recent = history.slice(-CONTEXT_TURNS);

  return [
    { role: 'system', content: buildSystemPrompt(material, language) },
    ...recent.map<LlmMessage>((turn) => ({ role: turn.role, content: turn.content })),
    { role: 'user', content: userText },
  ];
}