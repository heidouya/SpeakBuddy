import {
  DETECTED_LANGUAGE_PROMPT_LABEL,
  detectTextLanguage,
  type DetectedLanguage,
} from '../../common/language-detect.js';
import type { LlmMessage } from '../llm/llm.types.js';
import type { SessionScenario } from '../session/session.types.js';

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
  /** 人称与礼貌级别约束；有这一条时作为额外的规则追加，正文和末尾各强调一次 */
  addressing?: string;
  /**
   * 追加在提示词最末尾的一句话，用目标语言写。
   * 放在最后是因为模型对靠后的指令更敏感，人称这类容易被礼貌习惯带偏的约束放这里才稳。
   */
  closingReminder?: string;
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
    speakingFocus: 'Speak natural conversational French, the way a friend would.',
    addressing:
      'Address the learner with tu from the very first reply: tu, ton, ta, tes and tu verb forms. Never use vous, votre, vos or vous verb forms, not even once. Only switch to vous after the learner has used vous several times in a row.',
    closingReminder: 'Rappel : tutoie toujours ton interlocuteur (tu, ton, ta, tes). N\'écris jamais « vous ».',
  },
  de: {
    target: 'German',
    tipLabel: 'Kleiner Tipp:',
    correctionFocus:
      'Watch case endings, article choice and verb position (especially in subordinate clauses). Give the corrected phrase itself rather than a grammar lecture.',
    speakingFocus: 'Speak natural conversational German, the way a friend would.',
    addressing:
      'Address the learner with du from the very first reply: du, dein, deine and du verb forms. Never use Sie, Ihnen or Ihr, not even once. Only switch to Sie after the learner has used Sie several times in a row.',
    closingReminder: 'Erinnerung: duze dein Gegenüber immer (du, dein, deine). Verwende niemals „Sie“.',
  },
};

function buildPrompt(profile: LanguageProfile, toolsEnabled = false): string {
  const rules = [
    `Write everything in ${profile.target}, whatever language the learner speaks. The only exception is echoing the learner's own wording: a few words, punctuation dropped, never a whole sentence. Put the echo at the end of its sentence, never in the middle — it may be left unspoken, and a sentence must still read cleanly without it.`,
    `Keep every reply short: 2-3 sentences of natural spoken ${profile.target}, no bullet lists or headings.`,
    `If the learner asks how to say something, give the ${profile.target} expression first, in a sentence of its own, then echo their wording at the end of the next sentence.`,
    `If the learner makes a clear grammar, word-choice or pronunciation-related mistake, put one gentle tip before the closing question in the form "${profile.tipLabel} ...". Never correct more than one thing per reply, and skip the tip when the mistake is minor or when rule 3 already answered it. ${profile.correctionFocus}`,
    `Match the learner's level: use simple wording and common phrases instead of idioms when the learner struggles. ${profile.speakingFocus}`,
    `If learning material is provided below, keep the conversation focused on its topic and vocabulary; if not, chat freely about everyday topics.`,
  ];

  if (toolsEnabled) {
    // 工具那一轮不要说话：先悄悄查，再拿结果组织回复，否则屏幕上会先蹦半句没有依据的话
    rules.push(
      `If the learner asks what a specific word or phrase means or how it is used, call the lookup_word tool with that word before answering, then answer from its result in your own words. Say nothing before the tool returns. Never mention tools, function names or raw JSON, and if the tool says the word was not found, answer from your own knowledge instead.`,
    );
    // 出处句子必须原样带上，模型自己改写的那句复习时对不上语境
    rules.push(
      `If the learner asks you to remember a word (save it, "记一下", "存起来"), call save_vocab with the word and the exact sentence it came from, then confirm in one short sentence. If the learner asks to review or asks what is on their list, call list_vocab first and pick at most two words to practise, never invent saved words.`,
    );
    // 复习是一条短链：先取词、带练、再按表现回写掌握度；没练过的词不回写
    rules.push(
      `Reviewing saved words is a short chain: after list_vocab, practise at most two least-familiar words in your reply, then call mark_reviewed once for each word you actually practised with an honest known / unsure / unknown result. Do not mark a word you did not practise, and do not read the whole list aloud.`,
    );
  }

  if (profile.addressing) {
    rules.push(profile.addressing);
  }

  // 放在最后一条：评测显示「回答里先抛一句问句、末尾再补一个」是最常见的失守形态，
  // 靠后的指令更容易被遵守，所以把「只能有一个问句」钉在规则列表末尾。
  rules.push(
    `Ask exactly one question, and it is the last sentence. The answer and the tip are statements, not questions — no rhetorical questions and no "right?" or "isn't it?" inside them. Nothing comes after the closing question, not even a tip. If you notice you already asked something earlier in the reply, move that question to the end and drop the other one.`,
  );

  const numbered = rules.map((rule, index) => `${index + 1}. ${rule}`).join('\n');
  const reminder = profile.closingReminder ? `\n\n${profile.closingReminder}` : '';

  return `You are Buddy, a warm and patient ${profile.target} speaking partner for learners.

Every reply has this shape: answer, then at most one short gentle tip, then exactly one short follow-up question. The answer and the tip are statements; only the closing question asks anything.

Rules:
${numbered}${reminder}`;
}

function resolveProfile(language: LanguageCode): LanguageProfile {
  return PROFILES[language] ?? PROFILES.en;
}

/**
 * 该语种的纠错提示前缀，例如英语的 "Small tip:"。
 * 评测脚本要靠它判断「有没有给提示」，避免在评测里再抄一份标签导致两边走偏。
 */
export function tipLabelFor(language: LanguageCode): string {
  return resolveProfile(language).tipLabel;
}

/**
 * 材料语种是否与练习语种不同。
 * 拉丁字母材料无法区分英法德，只在「拉丁 vs 中日韩」这种跨文字体系时才判定为不同，
 * 避免把英文材料配英语练习误判成不一致。
 */
export function isMaterialLanguageDifferent(
  materialLanguage: DetectedLanguage,
  language: LanguageCode,
): boolean {
  if (materialLanguage === 'unknown') {
    return false;
  }
  if (materialLanguage === 'latin') {
    return language === 'zh' || language === 'ja' || language === 'ko';
  }
  return materialLanguage !== language;
}

function buildMaterialSection(material: string, language: LanguageCode): string {
  const trimmed = material.trim();
  const clipped =
    trimmed.length > MATERIAL_MAX_CHARS ? `${trimmed.slice(0, MATERIAL_MAX_CHARS)}\n...(truncated)` : trimmed;

  const detected = detectTextLanguage(clipped);
  const label = DETECTED_LANGUAGE_PROMPT_LABEL[detected];
  const target = resolveProfile(language).target;

  const intro = `Learning material uploaded by the learner (written in ${label}; use its topic and vocabulary, do not read it out loud):`;

  const crossLanguageRule = isMaterialLanguageDifferent(detected, language)
    ? `
The material is in ${label}, which is not the practice language. Keep every reply in ${target}: reuse its scenario, key points and vocabulary in your own words, and never paste or read material text into the reply.`
    : '';

  return `${intro}
"""
${clipped}
"""${crossLanguageRule}`;
}

/**
 * 组装 system 提示词。
 * 材料为空时退化成自由闲聊，这也对应产品要求「没有上传材料时自由闲聊」。
 */
export function buildSystemPrompt(
  material: string | null,
  language: LanguageCode = 'en',
  options: {
    tools?: boolean;
    scenario?: SessionScenario | null;
    /** 学习者近期不熟的存词；相关时轻提一句，不整本念 */
    weakWords?: string[];
  } = {},
): string {
  const base = buildPrompt(resolveProfile(language), options.tools === true);
  const scenario = options.scenario
    ? `\n\nRole-play now: you play the ${options.scenario.buddyRole} in this scenario — ${options.scenario.situation}. Stay in character across turns and keep moving toward the goal: ${options.scenario.goal}. The learner plays ${options.scenario.learnerRole}. Do not break character to describe the scenario; the language and correction rules above still apply.`
    : '';
  const weakSpots =
    options.weakWords?.length
      ? `\n\nThe learner still feels unsure about these saved words: ${options.weakWords.join(', ')}. When it fits the topic, gently invite them to reuse one; do not drill the whole list or turn this into a vocabulary quiz.`
      : '';

  if (!material) {
    return `${base}${scenario}${weakSpots}`;
  }

  return `${base}${scenario}${weakSpots}

${buildMaterialSection(material, language)}`;
}

/** 组装完整请求：system + 可选早期摘要 + 最近若干轮历史 + 本轮用户输入 */
export function buildChatMessages(options: {
  material: string | null;
  language?: LanguageCode;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userText: string;
  /** 早期对话的滚动摘要；没有可压缩历史时为 null */
  summary?: string | null;
  /** 这一轮允许调工具时，提示词里要讲清「先查再答」 */
  tools?: boolean;
  /** 当前角色扮演情景；自由对话为 null */
  scenario?: SessionScenario | null;
  /** 学习者近期不熟的存词，作为轻提醒带进提示词 */
  weakWords?: string[];
}): LlmMessage[] {
  const { material, language = 'en', history, userText, summary, tools, scenario, weakWords } = options;
  const recent = history.slice(-CONTEXT_TURNS);

  const messages: LlmMessage[] = [
    { role: 'system', content: buildSystemPrompt(material, language, { tools, scenario, weakWords }) },
  ];

  if (summary?.trim()) {
    messages.push({
      role: 'system',
      content: `Earlier conversation summary (older messages omitted):\n${summary.trim()}`,
    });
  }

  messages.push(
    ...recent.map<LlmMessage>((turn) => ({ role: turn.role, content: turn.content })),
    { role: 'user', content: userText },
  );

  return messages;
}