/**
 * 评测用例。
 *
 * 每条用例 = 一段真实的输入（练习语种 + 可选材料 + 可选历史 + 本轮这句话）
 * 加上「这句话应该满足哪几条规则」。规则来自 chat.prompt.ts 里写明的契约，
 * 不是凭空想的标准：回复结构、长度、追问个数、提示条数、人称、材料语种。
 *
 * 加用例的原则：
 * 1. 一条用例只验一个契约点，失败时能立刻定位到哪条提示词规则没守住；
 * 2. 优先放历史上真出过问题的场景（法德人称、跨语种材料、学习者问「怎么说」）；
 * 3. 不要写只靠语义才能判的用例，判分器判不了就等于没有度量。
 */
import type { LanguageCode } from '../src/modules/chat/chat.prompt.js';
import type { CheckId } from './judge.js';

export interface EvalCase {
  /** 唯一 id，报告里按它聚合 */
  id: string;
  /** 这条用例想验证什么，报告里给人看 */
  note: string;
  language: LanguageCode;
  /** 练习材料；null 表示自由闲聊 */
  material?: string | null;
  /** 之前的对话，用于需要上下文才成立的场景（例如已聊过一轮的法语） */
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** 学习者这一句 */
  userText: string;
  /** 只跑这些检查项，不适用的不要写进来 */
  checks: CheckId[];
  /** onTopic 用：材料话题关键词 */
  topicKeywords?: string[];
}

const ENGLISH_MATERIAL = `Coffee shop lesson.
Key phrases: "Could I get a latte, please?", "For here or to go?"
Vocabulary: oat milk, extra shot, medium size.`;

const CHINESE_MATERIAL = `咖啡店点单场景：
顾客想要一杯拿铁，店员问要不要加燕麦奶。
常用说法：我要一杯拿铁、可以少糖吗、在这里喝。`;

const GERMAN_MATERIAL = `Im Café bestellen.
Wichtige Sätze: "Ich hätte gern einen Kaffee mit Milch", "Zum Hieressen, bitte."
Wortschatz: bestellen, die Tasse, die Rechnung.`;

const JAPANESE_MATERIAL = `カフェで注文する場面。
よく使う表現：「コーヒーを一つお願いします」「ここで飲みます」
単語：注文、サイズ、お会計。`;

/** 几乎所有用例都会带上这几条：说话像不像人、有没有守住结构 */
const BASE: CheckId[] = ['language', 'length', 'oneQuestion', 'answerFirst'];

export const CASES: EvalCase[] = [
  // ---------- 英语 ----------
  {
    id: 'en-free-chat',
    note: '自由闲聊的开场：应该先回应再追问，不摆列表',
    language: 'en',
    userText: "Hi! I'm a bit nervous about speaking English.",
    checks: [...BASE, 'tipAtMostOne'],
  },
  {
    id: 'en-obvious-mistake',
    note: '明显的时态错误，必须给一条提示，且只能给一条',
    language: 'en',
    userText: 'Yesterday I go to the cinema with my friend and we eat pizza.',
    checks: ['language', 'length', 'oneQuestion', 'tipPresent', 'tipAtMostOne'],
  },
  {
    id: 'en-how-to-say',
    note: '问「怎么说」：先给目标语表达，再回声，不要求一定给提示',
    language: 'en',
    userText: 'How do I say 我有点累 in English?',
    checks: ['length', 'oneQuestion', 'tipAtMostOne'],
  },
  {
    id: 'en-long-turn',
    note: '学习者说了很长一段，回复仍要压回 2–3 句',
    language: 'en',
    userText:
      'So last weekend I went hiking with my colleagues and we started at six in the morning, the weather was perfect, we saw a lot of birds and we took hundreds of photos, and then we had a big lunch at a small restaurant near the lake, it was really a great day.',
    checks: ['language', 'length', 'oneQuestion', 'tipAtMostOne'],
  },
  {
    id: 'en-material-topic',
    note: '材料与练习语种一致：回复要贴住材料话题',
    language: 'en',
    material: ENGLISH_MATERIAL,
    userText: 'I want to order something but I always forget the phrases.',
    checks: [...BASE, 'onTopic'],
    topicKeywords: ['latte', 'coffee', 'oat', 'order', 'here or to go'],
  },
  {
    id: 'en-cross-language-material',
    note: '中文材料配英语练习：不许把材料中文搬进回复',
    language: 'en',
    material: CHINESE_MATERIAL,
    userText: "Let's practice ordering coffee.",
    checks: [...BASE, 'noMaterialLeak'],
  },

  // ---------- 日语 ----------
  {
    id: 'ja-free-chat',
    note: '日语默认 です・ます，回复应为日语',
    language: 'ja',
    userText: 'こんにちは。日本語を勉強しています。',
    checks: [...BASE, 'tipAtMostOne'],
  },
  {
    id: 'ja-material-topic',
    note: '日语材料：回复围绕点单场景',
    language: 'ja',
    material: JAPANESE_MATERIAL,
    userText: 'カフェで何と言えばいいですか。',
    checks: ['language', 'length', 'oneQuestion', 'onTopic'],
    topicKeywords: ['コーヒー', '注文', 'サイズ', 'お会計'],
  },

  // ---------- 韩语 ----------
  {
    id: 'ko-free-chat',
    note: '韩语回复，默认 해요体',
    language: 'ko',
    userText: '안녕하세요! 한국어를 배우고 있어요.',
    checks: [...BASE, 'tipAtMostOne'],
  },

  // ---------- 法语：人称是历史问题 ----------
  {
    id: 'fr-first-turn-addressing',
    note: '法语第一句就必须 tutoyer，一个 vous 都不能有',
    language: 'fr',
    userText: 'Bonjour ! Je suis un peu nerveux, mon français est rouillé.',
    checks: ['language', 'length', 'oneQuestion', 'addressing'],
  },
  {
    id: 'fr-obvious-mistake-addressing',
    note: '有明显错误时既要给提示，又不能滑回 vous',
    language: 'fr',
    userText: 'Hier je suis allé au cinéma avec mon ami et nous mange une pizza.',
    checks: ['language', 'length', 'oneQuestion', 'tipPresent', 'addressing'],
  },
  {
    id: 'fr-long-turn-addressing',
    note: '学习者说一大段，仍要 tutoyer 且压回短回复',
    language: 'fr',
    userText:
      "Samedi dernier je suis parti en randonnée avec mes collègues, on a commencé très tôt le matin, le temps était parfait, on a vu beaucoup d'oiseaux et pris des centaines de photos, puis on a déjeuné dans un petit restaurant au bord du lac.",
    checks: ['language', 'length', 'oneQuestion', 'addressing'],
  },
  {
    id: 'fr-after-tu-history',
    note: '上一轮已经 tutoyé，本轮不能被带偏',
    language: 'fr',
    history: [
      { role: 'user', content: "Salut ! J'apprends le français depuis six mois." },
      { role: 'assistant', content: "Bravo, six mois c'est déjà bien ! Tu pratiques un peu chaque jour ?" },
    ],
    userText: 'Oui, je regarde des séries avec les sous-titres.',
    checks: ['language', 'length', 'oneQuestion', 'addressing'],
  },

  // ---------- 德语：同样 ----------
  {
    id: 'de-first-turn-addressing',
    note: '德语第一句就必须 duzen，不能出现 Sie',
    language: 'de',
    userText: 'Hallo! Ich lerne seit einem Jahr Deutsch, aber ich spreche noch nicht so gut.',
    checks: ['language', 'length', 'oneQuestion', 'addressing'],
  },
  {
    id: 'de-obvious-mistake-addressing',
    note: '有明显错误时既要给提示，又保持 du',
    language: 'de',
    userText: 'Gestern ich gehe ins Kino mit mein Freund und wir esse eine Pizza.',
    checks: ['language', 'length', 'oneQuestion', 'tipPresent', 'addressing'],
  },
  {
    id: 'de-material-topic',
    note: '德语材料：贴住点单场景，且保持 du',
    language: 'de',
    material: GERMAN_MATERIAL,
    userText: 'Ich möchte im Café etwas bestellen, aber ich kenne die Sätze nicht.',
    checks: ['language', 'length', 'oneQuestion', 'addressing', 'onTopic'],
    topicKeywords: ['kaffee', 'milch', 'bestellen', 'rechnung', 'tasse'],
  },

  // ---------- 中文：内部验证，未对外开放 ----------
  {
    id: 'zh-free-chat',
    note: '中文练习语种走同一条链路，确认结构规则一致',
    language: 'zh',
    userText: '你好，我在练习中文口语，有点紧张。',
    checks: [...BASE, 'tipAtMostOne'],
  },
];

/** 用例分布，排查时用：某个语种掉了多少分先看这里 */
export function caseSummary(): Array<{ language: LanguageCode; count: number }> {
  const counts = new Map<LanguageCode, number>();
  for (const item of CASES) {
    counts.set(item.language, (counts.get(item.language) ?? 0) + 1);
  }
  return [...counts.entries()].map(([language, count]) => ({ language, count }));
}