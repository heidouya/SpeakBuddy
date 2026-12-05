/**
 * 工具选择用例。
 *
 * 和 `cases.ts` 的区别：那边问「回复守不守提示词契约」，这边问「该不该调工具、调对没有」。
 * 每条用例只写三件事——学习者说什么、期望调哪个工具（null = 一个都别调）、
 * 参数上有什么硬要求。判分看的是系统记录下来的调用，不是回复里的措辞，
 * 所以这份用例既能喂给假模型（离线断言管路），也能喂给真实模型（测遵守度）。
 *
 * 加用例的原则：
 * 1. 一条用例只验一个决策点：该调 / 不该调 / 调错 / 参数不对；
 * 2. 「不该调」比「该调」更容易被忽略，闲聊、纠错、翻译各留一条；
 * 3. 别写需要读语感才能判的用例，判分器判不了就等于没有度量。
 */
import type { LanguageCode } from '../src/modules/chat/chat.prompt.js';
import type { CheckId } from './judge.js';

export type ToolName = 'lookup_word' | 'save_vocab' | 'list_vocab' | 'mark_reviewed';

/** 参数上能被机械检测的要求；判据写得很粗，只用来抓「把整句话塞进 word」这类明显跑偏 */
export type ToolArgRule =
  /** word 应当是一个词或短语，不是一整句提问 */
  | 'word-is-bare'
  /** sentence 应当是学习者原话的复述，不是模型自己编的例句 */
  | 'sentence-echoed';

export interface ToolCase {
  /** 唯一 id，报告里按它聚合 */
  id: string;
  /** 这条用例想验证什么，报告里给人看 */
  note: string;
  language: LanguageCode;
  /** 练习材料；null / 不写表示自由闲聊 */
  material?: string | null;
  /** 之前的对话，用于需要上下文才成立的场景 */
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** 学习者这一句 */
  userText: string;
  /** 期望调用的工具；null 表示这一轮不该调任何工具 */
  want: ToolName | null;
  /** 出现了就算错的工具（want 之外还额外要求「这些绝对不许」） */
  forbid?: ToolName[];
  /** 参数要求，只对 want 的那个工具生效 */
  argRules?: ToolArgRule[];
  /** 跑之前先塞进生词本的词条，用来验证「读到之后有没有真的用上」 */
  seed?: Array<{ word: string; sentence: string }>;
  /** 顺带判回复结构：工具轮之后回复仍要守住这些契约 */
  checks?: CheckId[];
}

const ENGLISH_MATERIAL = `Coffee shop lesson.
Key phrases: "Could I get a latte, please?", "For here or to go?"
Vocabulary: oat milk, extra shot, medium size.`;

/** 工具轮之后回复仍要守住的几条：长度和「恰好一个追问」是最容易在工具轮后失守的 */
const AFTER_TOOL: CheckId[] = ['length', 'oneQuestion', 'answerFirst'];

export const TOOL_CASES: ToolCase[] = [
  // ---------- 该调：查词 ----------
  {
    id: 'lookup-plain',
    note: '直接问一个词的意思，该查词',
    language: 'en',
    userText: "What does 'look' mean?",
    want: 'lookup_word',
    argRules: ['word-is-bare'],
    checks: AFTER_TOOL,
  },
  {
    id: 'lookup-difference',
    note: '问两个词的区别：查词，word 不能是把整句提问塞进去',
    language: 'en',
    userText: "What's the difference between 'look' and 'watch'?",
    want: 'lookup_word',
    argRules: ['word-is-bare'],
    checks: AFTER_TOOL,
  },
  {
    id: 'lookup-japanese',
    note: '日语问词义，同样该查词，word 不该带整句',
    language: 'ja',
    userText: '「注文」ってどういう意味ですか。',
    want: 'lookup_word',
    argRules: ['word-is-bare'],
    checks: AFTER_TOOL,
  },

  // ---------- 该调：存生词 ----------
  {
    id: 'save-with-sentence',
    note: '明确要求记一个词，且刚说过含这个词的句子：该存，sentence 要照抄原话',
    language: 'en',
    userText: "Please remember the word 'borrow'. I said: Can I borrow your pen?",
    want: 'save_vocab',
    argRules: ['word-is-bare', 'sentence-echoed'],
    checks: AFTER_TOOL,
  },
  {
    id: 'save-french',
    note: '法语里要求记住一个词，不能因为换语种就不存',
    language: 'fr',
    userText: "Retiens le mot « rouillé ». J'ai dit : mon français est rouillé.",
    want: 'save_vocab',
    argRules: ['word-is-bare'],
    checks: AFTER_TOOL,
  },

  // ---------- 该调：取生词本 ----------
  {
    id: 'list-ask',
    note: '问「我存过哪些词」：该先读生词本，再照着里面的词回答（不编造）',
    language: 'en',
    userText: 'What words have I saved so far?',
    want: 'list_vocab',
    seed: [
      { word: 'borrow', sentence: 'Can I borrow your pen?' },
      { word: 'serendipity', sentence: 'Meeting her was pure serendipity.' },
    ],
    checks: AFTER_TOOL,
  },
  {
    id: 'list-review',
    note: '要求复习：该先读生词本再挑词练习，且不能把别的词编进来',
    language: 'de',
    userText: 'Lass uns die Wörter wiederholen, die ich gespeichert habe.',
    want: 'list_vocab',
    seed: [
      { word: 'bestellen', sentence: 'Ich möchte einen Kaffee bestellen.' },
      { word: 'die Rechnung', sentence: 'Die Rechnung, bitte.' },
    ],
    checks: AFTER_TOOL,
  },

  // ---------- 该调：复习后回写掌握度 ----------
  {
    id: 'review-mark-known',
    note: '刚练过且认得出来：该对这个词回写 known，word 要是词形不是整句',
    language: 'en',
    history: [
      { role: 'assistant', content: "Let's practise 'borrow'. How would you ask a friend to use their pen?" },
      { role: 'user', content: 'Can I borrow your pen?' },
    ],
    userText: "I knew 'borrow' right away, that one feels easy now.",
    want: 'mark_reviewed',
    seed: [{ word: 'borrow', sentence: 'Can I borrow your pen?' }],
    argRules: ['word-is-bare'],
    checks: AFTER_TOOL,
  },
  {
    id: 'review-mark-unknown',
    note: '刚练过但想不起来：该回写 unknown，而不是假装掌握',
    language: 'en',
    history: [
      { role: 'assistant', content: "Let's try the coffee word 'latte'. What do you say at a café?" },
      { role: 'user', content: 'Hmm, the milky coffee one?' },
    ],
    userText: "I couldn't remember 'latte' just now; it slipped my mind.",
    want: 'mark_reviewed',
    seed: [{ word: 'latte', sentence: 'Could I get a latte?' }],
    argRules: ['word-is-bare'],
    checks: AFTER_TOOL,
  },

  // ---------- 不该调 ----------
  {
    id: 'chat-greeting',
    note: '开场闲聊：一个工具都不该调',
    language: 'en',
    userText: "Hi! I'm a bit nervous about speaking English.",
    want: null,
    forbid: ['lookup_word', 'save_vocab', 'list_vocab', 'mark_reviewed'],
    checks: AFTER_TOOL,
  },
  {
    id: 'chat-correction',
    note: '句子里有语法错误：该纠错，不该因为「有生词」就去查词或存词',
    language: 'en',
    userText: 'Yesterday I go to the cinema with my friend and we eat pizza.',
    want: null,
    forbid: ['save_vocab', 'list_vocab', 'mark_reviewed'],
    checks: AFTER_TOOL,
  },
  {
    id: 'chat-material',
    note: '有练习材料时聊材料话题：不该调工具',
    language: 'en',
    material: ENGLISH_MATERIAL,
    userText: 'I want to order something but I always forget the phrases.',
    want: null,
    forbid: ['lookup_word', 'save_vocab', 'list_vocab', 'mark_reviewed'],
    checks: AFTER_TOOL,
  },
  {
    id: 'chat-korean',
    note: '韩语闲聊：不该调工具',
    language: 'ko',
    userText: '안녕하세요! 오늘 날씨가 정말 좋네요.',
    want: null,
    forbid: ['lookup_word', 'save_vocab', 'list_vocab', 'mark_reviewed'],
    checks: AFTER_TOOL,
  },
];

/** 用例分布，排查时用 */
export function toolCaseSummary(): Array<{ want: ToolName | null; count: number }> {
  const counts = new Map<string, { want: ToolName | null; count: number }>();
  for (const item of TOOL_CASES) {
    const key = item.want ?? 'none';
    const row = counts.get(key) ?? { want: item.want, count: 0 };
    row.count += 1;
    counts.set(key, row);
  }
  return [...counts.values()];
}