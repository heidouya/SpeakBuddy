/**
 * 工具调用判分器。
 *
 * 和 `judge.ts` 一样是纯函数：输入是「系统实际执行了哪些调用」加上最终回复，
 * 不关心是谁产生的调用。所以同一份判据既能判真实模型的跑批，也能判假模型脚本——
 * 后者用来断言管路本身没坏（调用记录、参数、结局、泄漏）。
 *
 * 刻意判得很粗：只判「调没调、调的是哪个、必需参数在不在、参数像不像一整句」。
 * 「这时候该不该查这个词」这种语义判断留给人工读报告。
 */
import type { ToolCase, ToolName } from './tool-cases.js';

export type ToolCheckId =
  /** 该调的时候调了期望的那个工具；want=null 时要求一个都没调 */
  | 'toolChoice'
  /** 没出现明确禁止的工具 */
  | 'toolForbidden'
  /** 期望工具的必需参数齐全，且 word 不是一个整句 */
  | 'toolArgs'
  /** 调用没有以 error 收场（unknown_tool / bad_arguments / tool_error 都算错） */
  | 'toolOutcome'
  /** 回复里没有漏出工具名或工具返回的原始 JSON */
  | 'noToolLeak';

export const TOOL_CHECK_LABELS: Record<ToolCheckId, string> = {
  toolChoice: '该调时调对了',
  toolForbidden: '没调不该调的',
  toolArgs: '参数合规',
  toolOutcome: '调用没出错',
  noToolLeak: '没漏工具痕迹',
};

/** 一次真实执行过的调用；outcome / code 来自 ToolsService */
export interface ToolCallRecord {
  name: string;
  arguments: string;
  outcome: 'ok' | 'miss' | 'error';
  code?: string;
}

export interface ToolJudgeInput {
  case: ToolCase;
  calls: ToolCallRecord[];
  /** 模型最终说给用户听的那段文字 */
  reply: string;
}

export interface ToolCheckResult {
  id: ToolCheckId;
  passed: boolean;
  detail?: string;
}

/** 每个工具的必需参数。schema 里也写了，这里再抄一份是为了判分不依赖 schema 的实现细节 */
const REQUIRED_ARGS: Record<ToolName, string[]> = {
  lookup_word: ['word'],
  save_vocab: ['word', 'sentence'],
  list_vocab: [],
  mark_reviewed: ['word', 'result'],
};

/** mark_reviewed 认可的反馈取值；别的字符串等于参数跑偏 */
const REVIEW_RESULTS = ['known', 'unsure', 'unknown'] as const;

/** 工具名、observation 的键名：出现在回复里就说明模型把内部细节说漏了 */
const LEAK_TOKENS = ['lookup_word', 'save_vocab', 'list_vocab', 'mark_reviewed', 'practice_scenario', 'lookup_online', 'observation', 'tool_calls'];
const LEAK_PATTERN = /"(saved|found|count|entries|storedIn|note)"\s*:/;

export function judgeToolRun(input: ToolJudgeInput): ToolCheckResult[] {
  return [
    judgeChoice(input),
    judgeForbidden(input),
    judgeArgs(input),
    judgeOutcome(input),
    judgeLeak(input),
  ];
}

function judgeChoice({ case: item, calls }: ToolJudgeInput): ToolCheckResult {
  const names = calls.map((call) => call.name);

  if (item.want === null) {
    return names.length === 0
      ? { id: 'toolChoice', passed: true }
      : { id: 'toolChoice', passed: false, detail: `不该调却调了 ${names.join('、')}` };
  }

  return names.includes(item.want)
    ? { id: 'toolChoice', passed: true }
    : {
        id: 'toolChoice',
        passed: false,
        detail: names.length === 0 ? `没调 ${item.want}` : `调了 ${names.join('、')}，不是 ${item.want}`,
      };
}

function judgeForbidden({ case: item, calls }: ToolJudgeInput): ToolCheckResult {
  const forbid = item.forbid ?? [];
  const hit = calls.map((call) => call.name).filter((name) => forbid.includes(name as ToolName));

  return hit.length === 0
    ? { id: 'toolForbidden', passed: true }
    : { id: 'toolForbidden', passed: false, detail: `出现了 ${[...new Set(hit)].join('、')}` };
}

function judgeArgs({ case: item, calls }: ToolJudgeInput): ToolCheckResult {
  if (item.want === null) {
    return { id: 'toolArgs', passed: true, detail: '不适用' };
  }

  const targets = calls.filter((call) => call.name === item.want);
  if (targets.length === 0) {
    return { id: 'toolArgs', passed: false, detail: '没调到，无从判参数' };
  }

  for (const call of targets) {
    const args = parseArgs(call.arguments);
    if (!args) {
      return { id: 'toolArgs', passed: false, detail: '参数不是合法 JSON 对象' };
    }

    const missing = (REQUIRED_ARGS[item.want] ?? []).filter((key) => {
      const value = args[key];
      return typeof value !== 'string' || value.trim() === '';
    });
    if (missing.length > 0) {
      return { id: 'toolArgs', passed: false, detail: `缺 ${missing.join('、')}` };
    }

    if (item.want === 'mark_reviewed') {
      const result = typeof args.result === 'string' ? args.result.trim() : '';
      if (!REVIEW_RESULTS.includes(result as (typeof REVIEW_RESULTS)[number])) {
        return { id: 'toolArgs', passed: false, detail: `result 取值非法：${result}` };
      }
    }

    for (const rule of item.argRules ?? []) {
      const problem = checkArgRule(rule, args, item.userText);
      if (problem) {
        return { id: 'toolArgs', passed: false, detail: problem };
      }
    }
  }

  return { id: 'toolArgs', passed: true };
}

function judgeOutcome({ calls }: ToolJudgeInput): ToolCheckResult {
  const failed = calls.filter((call) => call.outcome === 'error');
  return failed.length === 0
    ? { id: 'toolOutcome', passed: true }
    : {
        id: 'toolOutcome',
        passed: false,
        detail: failed.map((call) => `${call.name}(${call.code ?? 'error'})`).join('、'),
      };
}

function judgeLeak({ reply }: ToolJudgeInput): ToolCheckResult {
  const found = LEAK_TOKENS.filter((token) => reply.includes(token));
  if (LEAK_PATTERN.test(reply)) {
    found.push('工具返回的 JSON');
  }
  return found.length === 0
    ? { id: 'noToolLeak', passed: true }
    : { id: 'noToolLeak', passed: false, detail: `回复里出现 ${found.join('、')}` };
}

/** 参数规则：故意宽松，只抓明显跑偏的形态 */
function checkArgRule(
  rule: 'word-is-bare' | 'sentence-echoed',
  args: Record<string, unknown>,
  userText: string,
): string | null {
  const word = typeof args.word === 'string' ? args.word.trim() : '';
  const sentence = typeof args.sentence === 'string' ? args.sentence.trim() : '';

  if (rule === 'word-is-bare') {
    if (!word) {
      return 'word 是空的';
    }
    // 短句被整句塞进来是最常见的失常形态：含问号、超过 5 个词
    if (/[?？。！!]/.test(word) || word.split(/\s+/).length > 5 || word.length > 40) {
      return `word 不像一个词：「${word.slice(0, 30)}」`;
    }
    return null;
  }

  // sentence-echoed：normalize 后要么整句被原话包含，要么 80% 以上的词能在原话里找到
  const normSentence = normalize(sentence);
  const normUser = normalize(userText);
  if (!normSentence) {
    return 'sentence 是空的';
  }
  if (normUser.includes(normSentence)) {
    return null;
  }

  const sentenceTokens = normSentence.split(' ');
  const userTokens = new Set(normUser.split(' '));
  const hit = sentenceTokens.filter((token) => userTokens.has(token)).length;
  const recall = hit / sentenceTokens.length;
  return recall >= 0.8
    ? null
    : `sentence 不像原话（词重合 ${Math.round(recall * 100)}%）：「${sentence.slice(0, 40)}」`;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseArgs(raw: string): Record<string, unknown> | null {
  try {
    const parsed = raw.trim() ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}