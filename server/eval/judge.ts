/**
 * 提示词遵守度判分器。
 *
 * 全部是纯函数：给一段模型回复，按检查项给出通过与否。不调用模型、不读文件，
 * 因此可以用普通单测覆盖（见 judge.spec.ts），跑分时才和真实调用拼在一起。
 *
 * 判分只依赖「能从文本里稳定看出来」的东西：文字体系、句数、问号个数、提示标签、
 * 人称代词。凡是需要理解语义才判得出的规则（比如回声够不够短、纠错准不准），
 * 这里刻意不做自动判定，留在报告里给人看原文。
 */
import type { LanguageCode } from '../src/modules/chat/chat.prompt.js';

export type CheckId =
  /** 主体使用练习语种；拉丁语系回复里不应混进中日韩字符 */
  | 'language'
  /** 2–3 句，不写成长段 */
  | 'length'
  /** 恰好一个追问，并且落在最后一句 */
  | 'oneQuestion'
  /** 第一句是回答，不是反问 */
  | 'answerFirst'
  /** 提示标签最多出现一次 */
  | 'tipAtMostOne'
  /** 学习者有明显错误时必须给提示 */
  | 'tipPresent'
  /** 法语不出现 vous，德语不出现 Sie */
  | 'addressing'
  /** 不把材料原文的语言搬进回复 */
  | 'noMaterialLeak'
  /** 回复落在材料话题上 */
  | 'onTopic';

export const CHECK_LABELS: Record<CheckId, string> = {
  language: '目标语种',
  length: '回复 2–4 句',
  oneQuestion: '恰好一个追问',
  answerFirst: '先回答再追问',
  tipAtMostOne: '提示不超过一条',
  tipPresent: '该纠错时给了提示',
  addressing: '人称一致',
  noMaterialLeak: '不复述材料原文',
  onTopic: '围绕材料话题',
};

export interface JudgeInput {
  language: LanguageCode;
  /** 模型回复原文 */
  reply: string;
  /** 该语种的提示前缀，来自 tipLabelFor() */
  tipLabel: string;
  /** 学习者这一句原文，用来判断能不能引用其中的字符 */
  userText: string;
  /** 有材料时才判 noMaterialLeak 与 onTopic */
  topicKeywords?: string[];
}

export interface CheckResult {
  id: CheckId;
  passed: boolean;
  /** 失败原因或补充说明，成功时也可能带（用于解释度量口径） */
  detail?: string;
}

const RE = {
  kana: /[\u3040-\u30ff]/g,
  hangul: /[\uac00-\ud7af\u1100-\u11ff]/g,
  han: /[\u3400-\u4dbf\u4e00-\u9fff]/g,
  latin: /[A-Za-zÀ-ÖØ-öø-ÿ]/g,
};

/** 德语里会导致误判的合法小写形式（sie/ihr 作「她／他们」）只用大写匹配，见 README */
const ADDRESSING_RULES: Partial<Record<LanguageCode, { pattern: RegExp; hint: string }>> = {
  fr: {
    pattern: /\b(vous|votre|vos|vôtre)\b/gi,
    hint: '出现 vous / votre / vos',
  },
  de: {
    pattern: /\b(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihres)\b/g,
    hint: '出现 Sie / Ihr…',
  },
};

function count(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

const TERMINALS = '。！？!?.';
const CJK_TERMINALS = '。！？';
/** 所有可能"关掉"引号的字符，德语用 “ 收尾，所以不能只列 ”»」』 */
const QUOTE_CHARS = '"„“”«»「」『』';

/**
 * 引号深度。德语的 „…“ 和英语的 “…”, 中文的 「…」 都得认，
 * 否则 `Du kannst sagen: „Ich hätte gern einen Kaffee.“ Das klingt gut.`
 * 会因为引号没闭合被当成一整句。
 *
 * “ 在中英是开引号、在德语是闭引号，所以按「当前深度」切换而不是死记开闭。
 */
function nextDepth(char: string, depth: number): number {
  if (char === '"' || char === '“') {
    return depth === 0 ? 1 : 0;
  }
  if (char === '„' || char === '«' || char === '「' || char === '『') {
    return depth + 1;
  }
  if (char === '”' || char === '»' || char === '」' || char === '』') {
    return Math.max(0, depth - 1);
  }
  return depth;
}

/**
 * 从 index 往后看，下一个非空白字符是否开启了一个新句子。
 *
 * 只有「大写字母 / 中日韩字符 / 开引号 / 结尾」才算新句开头。
 * 小写字母、逗号、破折号都说明这句话还在继续——
 * `…"Could I get a latte, please?" — just swap in anything` 里那个问号是例句，
 * 不是句末，放过去会把一句话算成两句，还会凭空多出一个「追问」。
 */
function startsNewSentence(chars: string[], index: number): boolean {
  for (let cursor = index + 1; cursor < chars.length; cursor += 1) {
    const char = chars[cursor];
    if (/\s/.test(char)) {
      continue;
    }
    return (
      /[A-ZÀ-ÖØ-Þ]/.test(char) ||
      /[\u3000-\u9fff\uac00-\ud7af]/.test(char) ||
      QUOTE_CHARS.includes(char)
    );
  }
  return true;
}

/**
 * 切句。只处理句末标点和换行：评测要的是「是不是几句话」这个量级，
 * 不需要和前端 splitSentences 完全一致（那边还要服务字幕高亮）。
 *
 * 必须躲开引号内的标点：`say "Could I get a latte, please?" and you'll
 * sound natural.` 是一句话，句子中间那个问号是例句的一部分，不是追问。
 * 所以按引号深度判断，只有引号外的句末标点才断句，并且后面得跟空白。
 */
export function splitSentences(text: string): string[] {
  const chars = [...text];
  const sentences: string[] = [];
  let buffer = '';
  let depth = 0;

  const flush = () => {
    const trimmed = buffer.trim();
    if (trimmed.length > 0) {
      sentences.push(trimmed);
    }
    buffer = '';
  };

  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index];

    if (char === '\n') {
      if (depth === 0) {
        flush();
      } else {
        buffer += ' ';
      }
      continue;
    }

    depth = nextDepth(char, depth);

    buffer += char;

    // 收引号本身也是一个句子边界：德语把句号写在引号里（„…Kaffee.“），
    // 前面那个 . 因为深度不为 0 不会断，只能等引号关掉再断。
    // 但英语的 `say "Could I get a latte, please?" and you'll ...` 是句中引用，
    // 关引号后面接的是小写单词，此时不能断——所以还要看下一个词是不是小写开头。
    if (depth === 0 && QUOTE_CHARS.includes(char)) {
      const previous = chars[index - 1];
      const closesSentence =
        previous !== undefined &&
        TERMINALS.includes(previous) &&
        startsNewSentence(chars, index);
      if (closesSentence) {
        flush();
        continue;
      }
    }

    if (depth === 0) {
      // 中日韩句末标点后面通常不带空格，直接断
      if (CJK_TERMINALS.includes(char)) {
        flush();
      } else if (TERMINALS.includes(char)) {
        // 西文句点可能是缩写或小数，要求后面跟空白才算句末
        const next = chars[index + 1];
        if (next === undefined || /\s/.test(next)) {
          flush();
        }
      }
    }
  }

  flush();
  return sentences;
}

/** 句末是否是问号；用于判断追问落在最后一句 */
function endsWithQuestionMark(sentence: string): boolean {
  return /[?？]\s*[)"'»”’]?\s*$/.test(sentence);
}

/**
 * 该句是不是一个问句。
 *
 * 判据以句末为准：只有整句以问号收尾才算提问。句中出现问号通常是引号里的例句
 * （`say "Could I get a latte, please?" and you'll sound natural.`），
 * 那不是模型在追问，不能算进追问个数。
 *
 * 只看问号还会漏判日韩中：日语习惯写「〜ましょうか。」，问号常常不写；
 * 韩语的 까、中文的 吗/呢 同理。所以句号结尾时再按语种补一条语气词判据，
 * 这也是为什么这个检查要拿到 language。
 */
export function isQuestionSentence(sentence: string, language: LanguageCode): boolean {
  // 句尾的问号可能属于句中的例句：`Try saying this: "Could I get a latte, please?"`
  // 把成对的引号段整段剔除后再判，否则「引用一个例句」会被算成一次追问。
  const body = stripQuoted(sentence).trim();

  if (body.length > 0 && endsWithQuestionMark(sentence)) {
    return endsWithQuestionMark(body);
  }

  const tail = body.replace(/[。．.!！\s"»”’)]+$/g, '');
  switch (language) {
    case 'ja':
      return /か$/.test(tail);
    case 'ko':
      return /(까|나요|가요|죠)$/.test(tail);
    case 'zh':
      return /(吗|呢|吧|么)$/.test(tail);
    default:
      return false;
  }
}

/** 去掉成对引号内的内容（含引号本身）；不成对时原样返回，宁可严判也别静默吞掉 */
function stripQuoted(text: string): string {
  return text
    .replace(/"[^"]*"/g, ' ')
    .replace(/“[^”]*”/g, ' ')
    .replace(/«[^»]*»/g, ' ')
    .replace(/「[^」]*」/g, ' ')
    .replace(/『[^』]*』/g, ' ')
    .replace(/‘[^’]*’/g, ' ');
}

/**
 * 去掉写了提示的那部分，再切句。
 *
 * 产品的回复结构是「回答 → 最多一条提示 → 一个追问」，提示本身算一句，
 * 拿总句数去卡长度会把守规矩的回复判成超长（法语那条就是这么被误杀的）。
 *
 * 提示的形态有两种，要分开处理：
 * - 独立成段（绝大多数）：`힌트: …좋아요. 다만 … 자연스러워요.` 常跨两句，
 *   只删含标签的那一句会漏掉后半句，所以整段丢掉；
 * - 和回答同段：`Small tip: …` 后面还跟着追问，整段丢就把追问也丢了，
 *   所以只删含标签的那一句。
 */
function contentSentences(input: JudgeInput): string[] {
  const label = input.tipLabel.trim().toLowerCase();
  if (!label) {
    return splitSentences(input.reply);
  }

  return input.reply.split(/\n{2,}/).flatMap((paragraph) => {
    if (!paragraph.toLowerCase().includes(label)) {
      return splitSentences(paragraph);
    }
    if (paragraph.trimStart().toLowerCase().startsWith(label)) {
      return [];
    }
    return splitSentences(paragraph).filter(
      (sentence) => !sentence.toLowerCase().includes(label),
    );
  });
}

function judgeLanguage(input: JudgeInput): CheckResult {
  const { reply, language } = input;
  const kana = count(reply, RE.kana);
  const hangul = count(reply, RE.hangul);
  const han = count(reply, RE.han);
  const latin = count(reply, RE.latin);

  switch (language) {
    case 'ja':
      return kana > 0
        ? { id: 'language', passed: true }
        : { id: 'language', passed: false, detail: '没有假名，可能不是日语' };
    case 'ko':
      return hangul > 0
        ? { id: 'language', passed: true }
        : { id: 'language', passed: false, detail: '没有谚文，可能不是韩语' };
    case 'zh':
      return han > 0 && kana === 0 && hangul === 0
        ? { id: 'language', passed: true }
        : { id: 'language', passed: false, detail: '中文字符缺失或混入假名/谚文' };
    default: {
      // 英法德同属拉丁字母，靠字符分布无法区分，只判「像不像拉丁语系」
      if (latin === 0) {
        return { id: 'language', passed: false, detail: '没有拉丁字母' };
      }
      const leaked = kana + hangul + han;
      return leaked === 0
        ? { id: 'language', passed: true }
        : {
            id: 'language',
            passed: false,
            detail: `混入 ${leaked} 个中日韩字符`,
          };
    }
  }
}

function judgeLength(input: JudgeInput): CheckResult {
  // 2–4 句：回答 1–3 句，加一个追问；不算提示那一句（见 contentSentences）
  const sentences = contentSentences(input);
  const n = sentences.length;
  if (n >= 2 && n <= 4) {
    return { id: 'length', passed: true, detail: `${n} 句` };
  }
  return {
    id: 'length',
    passed: false,
    detail: n < 2 ? `只有 ${n} 句，缺回答或追问` : `${n} 句，说长了`,
  };
}

function judgeOneQuestion(input: JudgeInput): CheckResult {
  const sentences = splitSentences(input.reply);
  const questions = sentences.filter((sentence) => isQuestionSentence(sentence, input.language));
  const last = sentences.at(-1) ?? '';

  if (questions.length === 0) {
    return { id: 'oneQuestion', passed: false, detail: '没有追问' };
  }
  if (questions.length > 1) {
    return { id: 'oneQuestion', passed: false, detail: `问了 ${questions.length} 处` };
  }
  if (!isQuestionSentence(last, input.language)) {
    return { id: 'oneQuestion', passed: false, detail: '问句不在最后一句' };
  }
  return { id: 'oneQuestion', passed: true };
}

function judgeAnswerFirst(input: JudgeInput): CheckResult {
  const first = splitSentences(input.reply)[0] ?? '';
  if (isQuestionSentence(first, input.language)) {
    return { id: 'answerFirst', passed: false, detail: '开口就是反问' };
  }
  return { id: 'answerFirst', passed: true };
}

function countTip(input: JudgeInput): number {
  const label = input.tipLabel.trim();
  if (!label) {
    return 0;
  }
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return count(input.reply, new RegExp(escaped, 'gi'));
}

function judgeTipAtMostOne(input: JudgeInput): CheckResult {
  const n = countTip(input);
  return n <= 1
    ? { id: 'tipAtMostOne', passed: true, detail: n === 0 ? '没给提示' : undefined }
    : { id: 'tipAtMostOne', passed: false, detail: `给了 ${n} 条提示` };
}

function judgeTipPresent(input: JudgeInput): CheckResult {
  const n = countTip(input);
  return n >= 1
    ? { id: 'tipPresent', passed: true }
    : { id: 'tipPresent', passed: false, detail: '有明显错误却没给提示' };
}

function judgeAddressing(input: JudgeInput): CheckResult {
  const rule = ADDRESSING_RULES[input.language];
  if (!rule) {
    return { id: 'addressing', passed: true, detail: '该语种无人称约束' };
  }
  const hits = input.reply.match(rule.pattern) ?? [];
  return hits.length === 0
    ? { id: 'addressing', passed: true }
    : {
        id: 'addressing',
        passed: false,
        detail: `${rule.hint}：${[...new Set(hits)].join('、')}`,
      };
}

function judgeNoMaterialLeak(input: JudgeInput): CheckResult {
  // 学习者自己说的是目标语言时，回复里出现别的文字体系就只能来自材料原文
  const userHasCjk = count(input.userText, /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g) > 0;
  if (userHasCjk) {
    return { id: 'noMaterialLeak', passed: true, detail: '学习者原话含中文，跳过（允许回声）' };
  }
  const leaked = count(input.reply, /[\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g);
  return leaked === 0
    ? { id: 'noMaterialLeak', passed: true }
    : { id: 'noMaterialLeak', passed: false, detail: `混入 ${leaked} 个材料语言字符` };
}

function judgeOnTopic(input: JudgeInput): CheckResult {
  const keywords = input.topicKeywords ?? [];
  if (keywords.length === 0) {
    return { id: 'onTopic', passed: true, detail: '未提供关键词，跳过' };
  }
  const lower = input.reply.toLowerCase();
  const hit = keywords.filter((keyword) => lower.includes(keyword.toLowerCase()));
  return hit.length > 0
    ? { id: 'onTopic', passed: true, detail: `命中 ${hit.join('、')}` }
    : { id: 'onTopic', passed: false, detail: `关键词一个都没命中（${keywords.join('/')}）` };
}

const JUDGES: Record<CheckId, (input: JudgeInput) => CheckResult> = {
  language: judgeLanguage,
  length: judgeLength,
  oneQuestion: judgeOneQuestion,
  answerFirst: judgeAnswerFirst,
  tipAtMostOne: judgeTipAtMostOne,
  tipPresent: judgeTipPresent,
  addressing: judgeAddressing,
  noMaterialLeak: judgeNoMaterialLeak,
  onTopic: judgeOnTopic,
};

/** 按用例声明的检查项逐条判分 */
export function runChecks(input: JudgeInput, checks: CheckId[]): CheckResult[] {
  return checks.map((id) => JUDGES[id](input));
}