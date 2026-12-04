/**
 * 提示词评测跑批。
 *
 * 拿一批固定用例，走真实的提示词组装 + 真实的厂商接口，跑完按规则判分，
 * 输出「哪条规则守住了、哪条没守住」以及各语种的遵守率。
 *
 * 为什么用 vitest 跑：项目现有的 .js 后缀 ESM 导入只有 vitest / tsc 解析得了，
 * 直接用 node 跑 .ts 会因为 import './x.js' 找不到文件。评测不是断言型测试，
 * 这里只借它当 TypeScript 运行器，用例失败不会让进程退出码非零（度量工具不是闸门）。
 *
 * 用法（在 server 目录）：
 *   npm run eval                        # 全部用例，每条跑一次
 *   $env:EVAL_REPEAT=3; npm run eval    # 每条跑三次，看稳定性
 *   $env:EVAL_LANG=fr,de; npm run eval  # 只跑法语和德语
 *   $env:EVAL_DRY=1; npm run eval       # 只打印将要发的请求，不花钱
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { buildChatMessages, tipLabelFor, type LanguageCode } from '../src/modules/chat/chat.prompt.js';
import {
  DEFAULT_PROVIDER_ID,
  LLM_PROVIDERS,
  isLlmProviderId,
  type LlmProviderId,
} from '../src/modules/llm/llm.providers.js';
import type { LlmMessage } from '../src/modules/llm/llm.types.js';
import { CASES, caseSummary, type EvalCase } from './cases.js';
import { CHECK_LABELS, runChecks, type CheckId, type CheckResult } from './judge.js';

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = resolve(EVAL_DIR, '..');
const REPORT_DIR = resolve(EVAL_DIR, 'reports');

// 复用服务端的 .env：评测要和服务跑在同一套配置上，否则分数没有意义
try {
  process.loadEnvFile(resolve(SERVER_DIR, '.env'));
} catch {
  // 没有 .env 时退回纯 process.env，下面的密钥检查会给出提示
}

interface EvalConfig {
  provider: LlmProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}

function readConfig(): EvalConfig {
  const rawProvider = (process.env.LLM_PROVIDER ?? '').trim().toLowerCase();
  const provider = isLlmProviderId(rawProvider) ? rawProvider : DEFAULT_PROVIDER_ID;
  const preset = LLM_PROVIDERS[provider];

  return {
    provider,
    apiKey: (process.env.LLM_API_KEY ?? '').trim(),
    baseUrl: (process.env.LLM_BASE_URL ?? '').trim() || preset.baseUrl,
    model: (process.env.LLM_MODEL ?? '').trim() || preset.model,
    // 评测要用产品真实温度，否则分数偏乐观
    temperature: Number(process.env.EVAL_TEMPERATURE ?? process.env.LLM_TEMPERATURE ?? 0.7),
    maxTokens: Number(process.env.LLM_MAX_TOKENS ?? 300),
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 30000),
  };
}

interface CallResult {
  text: string;
  latencyMs: number;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

interface CompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: CallResult['usage'];
}

async function callModel(config: EvalConfig, messages: LlmMessage[]): Promise<CallResult> {
  if (!config.apiKey) {
    throw new Error('没有找到 LLM_API_KEY，请先在 server/.env 里配好密钥');
  }

  const startedAt = Date.now();
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      temperature: config.temperature,
      max_tokens: config.maxTokens,
      stream: false,
    }),
    signal: AbortSignal.timeout(config.timeoutMs),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const error = new Error(`厂商返回 ${response.status}：${body.slice(0, 200)}`);
    // 密钥错就别继续跑了，免得把 20 条用例全刷成失败
    (error as Error & { fatal?: boolean }).fatal =
      response.status === 401 || response.status === 403;
    throw error;
  }

  const data = (await response.json()) as CompletionResponse;
  const text = data.choices?.[0]?.message?.content?.trim() ?? '';

  return { text, latencyMs: Date.now() - startedAt, usage: data.usage };
}

/** 限并发地跑一批任务，避免一次性把厂商的每分钟额度打满 */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });

  await Promise.all(runners);
  return results;
}

interface RunResult {
  caseId: string;
  language: LanguageCode;
  sample: number;
  ok: boolean;
  latencyMs: number;
  reply: string;
  checks: CheckResult[];
  error?: string;
}

function pad(text: string, width: number): string {
  const visible = [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 2 : 1), 0);
  return text + ' '.repeat(Math.max(0, width - visible));
}

function formatPercent(passed: number, total: number): string {
  if (total === 0) {
    return '—';
  }
  return `${((passed / total) * 100).toFixed(0)}%`;
}

function buildReport(config: EvalConfig, results: RunResult[], startedAt: string) {
  const totals = { runs: results.length, passed: 0, errored: 0 };
  const byCheck = new Map<CheckId, { passed: number; total: number }>();
  const byLanguage = new Map<string, { passed: number; total: number }>();

  for (const result of results) {
    if (result.error) {
      totals.errored += 1;
    }
    const caseOk = !result.error && result.checks.every((check) => check.passed);
    totals.passed += caseOk ? 1 : 0;

    const lang = byLanguage.get(result.language) ?? { passed: 0, total: 0 };
    lang.total += 1;
    lang.passed += caseOk ? 1 : 0;
    byLanguage.set(result.language, lang);

    for (const check of result.checks) {
      const bucket = byCheck.get(check.id) ?? { passed: 0, total: 0 };
      bucket.total += 1;
      bucket.passed += check.passed ? 1 : 0;
      byCheck.set(check.id, bucket);
    }
  }

  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    provider: config.provider,
    model: config.model,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    totals,
    passRate: formatPercent(totals.passed, totals.runs),
    byLanguage: [...byLanguage.entries()].map(([language, stat]) => ({
      language,
      ...stat,
      passRate: formatPercent(stat.passed, stat.total),
    })),
    byCheck: [...byCheck.entries()].map(([id, stat]) => ({
      check: id,
      label: CHECK_LABELS[id],
      ...stat,
      passRate: formatPercent(stat.passed, stat.total),
    })),
    results,
  };
}

function printReport(report: ReturnType<typeof buildReport>): void {
  console.log('');
  console.log(
    `模型 ${report.provider} / ${report.model}，温度 ${report.temperature}，每条消息上限 ${report.maxTokens} tokens`,
  );
  console.log('');

  console.log(`${pad('用例', 30)}${pad('语种', 6)}${pad('样本', 6)}${pad('结果', 6)}${pad('耗时', 9)}失败项`);
  for (const result of report.results) {
    const failed = result.checks.filter((check) => !check.passed);
    const verdict = result.error ? 'ERR' : failed.length === 0 ? '✅' : '❌';
    const tail = result.error
      ? result.error.slice(0, 50)
      : failed.map((check) => `${CHECK_LABELS[check.id]}(${check.detail ?? ''})`).join('；');
    console.log(
      `${pad(result.caseId, 30)}${pad(result.language, 6)}${pad(`#${result.sample}`, 6)}${pad(verdict, 6)}${pad(`${result.latencyMs}ms`, 9)}${tail}`,
    );
  }

  console.log('');
  console.log('按检查项');
  for (const row of report.byCheck) {
    console.log(`  ${pad(row.label, 20)}${pad(row.passRate, 6)}  ${row.passed}/${row.total}`);
  }

  console.log('');
  console.log('按语种');
  for (const row of report.byLanguage) {
    console.log(`  ${pad(row.language, 6)}${pad(row.passRate, 6)}  ${row.passed}/${row.total}`);
  }

  console.log('');
  console.log(`总体：${report.passRate}（${report.totals.passed}/${report.totals.runs}），错误 ${report.totals.errored} 条`);
}

describe('提示词评测', () => {
  it(
    '跑完全部用例并输出报告',
    async () => {
      const config = readConfig();
      const languages = (process.env.EVAL_LANG ?? '')
        .split(',')
        .map((code) => code.trim())
        .filter(Boolean) as LanguageCode[];
      const onlyCase = (process.env.EVAL_CASE ?? '').trim();
      const repeat = Math.max(1, Number(process.env.EVAL_REPEAT ?? 1) || 1);
      const concurrency = Math.max(1, Number(process.env.EVAL_CONCURRENCY ?? 2) || 2);
      const dry = process.env.EVAL_DRY === '1';

      let selected: EvalCase[] = CASES;
      if (languages.length > 0) {
        selected = selected.filter((item) => languages.includes(item.language));
      }
      if (onlyCase) {
        selected = selected.filter((item) => item.id.includes(onlyCase));
      }

      if (selected.length === 0) {
        console.log('没有匹配的用例，检查 EVAL_LANG / EVAL_CASE');
        return;
      }

      const tasks = selected.flatMap((item) =>
        Array.from({ length: repeat }, (_, sample) => ({ item, sample: sample + 1 })),
      );

      const distribution = caseSummary()
        .map((row) => `${row.language}:${row.count}`)
        .join(' ');
      console.log(
        `用例 ${selected.length} 条（${distribution}），重复 ${repeat} 次，共 ${tasks.length} 次调用，并发 ${concurrency}`,
      );

      if (dry) {
        for (const { item } of tasks) {
          const messages = buildChatMessages({
            material: item.material ?? null,
            language: item.language,
            history: item.history ?? [],
            userText: item.userText,
          });
          console.log(`\n[${item.id}] ${item.note}`);
          console.log(`  system 长度 ${messages[0].content.length} 字符`);
          console.log(`  messages ${messages.length} 条`);
        }
        console.log('\nEVAL_DRY=1，未发起真实调用');
        return;
      }

      // 回放：只改判分规则时不必重新调模型，直接用上次存下的回复重新判分。
      // 调判分器时这个模式省掉大部分迭代成本，也让新旧分数可比。
      const replayPath = (process.env.EVAL_REPLAY ?? '').trim();
      if (replayPath) {
        const raw = JSON.parse(
          readFileSync(resolve(SERVER_DIR, replayPath), 'utf8'),
        ) as {
          startedAt: string;
          provider: EvalConfig['provider'];
          model: string;
          temperature: number;
          maxTokens: number;
          results: RunResult[];
        };

        const replayed: RunResult[] = raw.results.map((previous) => {
          const item = CASES.find((entry) => entry.id === previous.caseId);
          if (!item || previous.error) {
            return previous;
          }
          const checks = runChecks(
            {
              language: item.language,
              reply: previous.reply,
              tipLabel: tipLabelFor(item.language),
              userText: item.userText,
              topicKeywords: item.topicKeywords,
            },
            item.checks,
          );
          return { ...previous, checks, ok: checks.every((check) => check.passed) };
        });

        const replayConfig: EvalConfig = {
          provider: raw.provider,
          apiKey: '',
          baseUrl: '',
          model: raw.model,
          temperature: raw.temperature,
          maxTokens: raw.maxTokens,
          timeoutMs: 0,
        };

        const report = buildReport(replayConfig, replayed, raw.startedAt);
        console.log(`回放 ${replayPath}，未发起新调用`);
        printReport(report);

        mkdirSync(REPORT_DIR, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
        const file = resolve(REPORT_DIR, `${stamp}-replay.json`);
        writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
        console.log(`\n回放结果已写入 ${file}`);
        return;
      }

      const startedAt = new Date().toISOString();

      const results = await mapLimit(tasks, concurrency, async ({ item, sample }) => {
        const messages = buildChatMessages({
          material: item.material ?? null,
          language: item.language,
          history: item.history ?? [],
          userText: item.userText,
        });

        try {
          const { text, latencyMs } = await callModel(config, messages);
          const checks = runChecks(
            {
              language: item.language,
              reply: text,
              tipLabel: tipLabelFor(item.language),
              userText: item.userText,
              topicKeywords: item.topicKeywords,
            },
            item.checks,
          );

          return {
            caseId: item.id,
            language: item.language,
            sample,
            ok: checks.every((check) => check.passed),
            latencyMs,
            reply: text,
            checks,
          } satisfies RunResult;
        } catch (error) {
          const fatal = (error as Error & { fatal?: boolean }).fatal === true;
          const message = error instanceof Error ? error.message : String(error);

          if (fatal) {
            throw error;
          }

          return {
            caseId: item.id,
            language: item.language,
            sample,
            ok: false,
            latencyMs: 0,
            reply: '',
            checks: [],
            error: message,
          } satisfies RunResult;
        }
      });

      const report = buildReport(config, results, startedAt);
      printReport(report);

      mkdirSync(REPORT_DIR, { recursive: true });
      const stamp = startedAt.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
      const file = resolve(REPORT_DIR, `${stamp}.json`);
      writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
      console.log(`\n完整回复已写入 ${file}`);
    },
    30 * 60 * 1000,
  );
});