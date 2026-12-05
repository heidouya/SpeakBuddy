/**
 * 工具选择的真实跑批。
 *
 * 离线那份（`tool-pipeline.spec.ts`）证明管路没坏，但证明不了「模型会不会在该调的时候调」。
 * 这里拿同一份 `tool-cases.ts` 去问真模型，走的是线上同一条路：
 * 同一个提示词组装、同一个 LlmService（含重试与预算）、同一个 ToolsService。
 *
 * 判两件事：
 * 1. 工具选择——该调时调对了没有、不该调时忍住了没有、参数像不像话；
 * 2. 工具轮之后的回复结构——长度与「恰好一个追问」，这两条在工具轮后最容易失守。
 *
 * 用法（在 server 目录）：
 *   npm run eval:tools                       # 全部用例，每条跑一次
 *   $env:EVAL_REPEAT=3; npm run eval:tools   # 每条跑三次，看稳定性
 *   $env:EVAL_CASE=lookup; npm run eval:tools
 *   $env:EVAL_DRY=1; npm run eval:tools      # 只打印将要发的请求，不花钱
 *
 * 单独一份配置（vitest.eval-tools.config.ts），所以 `npm run eval` 不会顺手把它跑了。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigService } from '@nestjs/config';
import { describe, it } from 'vitest';
import { buildChatMessages, tipLabelFor } from '../src/modules/chat/chat.prompt.js';
import { runAgentLoop } from '../src/modules/chat/agent.loop.js';
import { LlmService } from '../src/modules/llm/llm.service.js';
import { MetricsService } from '../src/modules/metrics/metrics.service.js';
import { ListVocabTool } from '../src/modules/tools/list-vocab.tool.js';
import { LookupWordTool } from '../src/modules/tools/lookup-word.tool.js';
import { SaveVocabTool } from '../src/modules/tools/save-vocab.tool.js';
import { MarkReviewedTool } from '../src/modules/tools/mark-reviewed.tool.js';
import { ToolsService } from '../src/modules/tools/tools.service.js';
import { EmbeddingService } from '../src/modules/vocab/embedding.service.js';
import { MemoryVocabStore } from '../src/modules/vocab/memory-vocab.store.js';
import { CHECK_LABELS, runChecks } from './judge.js';
import { TOOL_CASES, toolCaseSummary, type ToolCase } from './tool-cases.js';
import { TOOL_CHECK_LABELS, judgeToolRun, type ToolCallRecord, type ToolCheckResult } from './tool-judge.js';

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = resolve(EVAL_DIR, '..');
const REPORT_DIR = resolve(EVAL_DIR, 'reports');

// 和服务端共用一个 .env：分数对应的必须是线上那份配置
try {
  process.loadEnvFile(resolve(SERVER_DIR, '.env'));
} catch {
  // 没有 .env 时下面会提示没有密钥
}

/** LlmService 只用到 get()，这里给一个直接读 process.env 的壳，避免为了跑批去起整个 Nest */
const configStub = { get: (key: string) => process.env[key] } as unknown as ConfigService;

interface RunResult {
  caseId: string;
  note: string;
  want: string | null;
  sample: number;
  calls: ToolCallRecord[];
  toolChecks: ToolCheckResult[];
  promptChecks: Array<{ id: string; passed: boolean; detail?: string }>;
  reply: string;
  latencyMs: number;
  error?: string;
}

function pad(text: string, width: number): string {
  const visible = [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 2 : 1), 0);
  return text + ' '.repeat(Math.max(0, width - visible));
}

function percent(passed: number, total: number): string {
  return total === 0 ? '—' : `${((passed / total) * 100).toFixed(0)}%`;
}

function formatCalls(calls: ToolCallRecord[]): string {
  if (calls.length === 0) {
    return '—';
  }
  return calls.map((call) => `${call.name}/${call.outcome}`).join(' → ');
}

/** 一条用例跑一次 */
async function runOne(
  item: ToolCase,
  sample: number,
  llm: LlmService,
  tools: ToolsService,
  store: MemoryVocabStore,
): Promise<RunResult> {
  const sessionId = `eval-tools-${item.id}-${sample}-${Date.now()}`;
  const messages = buildChatMessages({
    material: item.material ?? null,
    language: item.language,
    history: item.history ?? [],
    userText: item.userText,
    tools: true,
  });

  const calls: ToolCallRecord[] = [];
  let reply = '';
  const startedAt = Date.now();

  // 先铺好生词本：否则「我存过什么」永远拿到空列表，测不出它读不读、用不用
  for (const entry of item.seed ?? []) {
    await store.save({
      sessionId,
      word: entry.word,
      language: item.language,
      sentence: entry.sentence,
      source: null,
    });
  }

  for await (const event of runAgentLoop({
    messages,
    tools: tools.getDefinitions(),
    maxRounds: 3,
    // 兜底文案不影响判分，但必须存在，否则空回复会以异常形式出现
    fallbackText: 'Sorry, could you say that again?',
    callModel: (turnMessages, turnTools) =>
      llm.streamTurn(turnMessages, { tools: turnTools.length > 0 ? turnTools : undefined }),
    callTool: async (call) => {
      const execution = await tools.execute(call, { language: item.language, sessionId });
      calls.push({
        name: call.name,
        arguments: call.arguments,
        outcome: execution.outcome,
        code: execution.code,
      });
      return { outcome: execution.outcome, content: execution.observation };
    },
  })) {
    if (event.type === 'delta') {
      reply += event.text;
    }
  }

  const trimmed = reply.trim();
  const toolChecks = judgeToolRun({ case: item, calls, reply: trimmed });
  const promptChecks = item.checks?.length
    ? runChecks(
        {
          language: item.language,
          reply: trimmed,
          tipLabel: tipLabelFor(item.language),
          userText: item.userText,
        },
        item.checks,
      )
    : [];

  return {
    caseId: item.id,
    note: item.note,
    want: item.want,
    sample,
    calls,
    toolChecks,
    promptChecks,
    reply: trimmed,
    latencyMs: Date.now() - startedAt,
  };
}

function buildReport(results: RunResult[], provider: string, model: string, startedAt: string) {
  const totals = { runs: results.length, passed: 0, errored: 0 };
  const byToolCheck = new Map<string, { passed: number; total: number }>();
  const byPromptCheck = new Map<string, { passed: number; total: number }>();

  for (const result of results) {
    if (result.error) {
      totals.errored += 1;
    }
    const ok =
      !result.error &&
      result.toolChecks.every((check) => check.passed) &&
      result.promptChecks.every((check) => check.passed);
    totals.passed += ok ? 1 : 0;

    for (const check of result.toolChecks) {
      const bucket = byToolCheck.get(check.id) ?? { passed: 0, total: 0 };
      bucket.total += 1;
      bucket.passed += check.passed ? 1 : 0;
      byToolCheck.set(check.id, bucket);
    }
    for (const check of result.promptChecks) {
      const bucket = byPromptCheck.get(check.id) ?? { passed: 0, total: 0 };
      bucket.total += 1;
      bucket.passed += check.passed ? 1 : 0;
      byPromptCheck.set(check.id, bucket);
    }
  }

  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    provider,
    model,
    totals,
    passRate: percent(totals.passed, totals.runs),
    byToolCheck: [...byToolCheck.entries()].map(([id, stat]) => ({
      check: id,
      label: TOOL_CHECK_LABELS[id as keyof typeof TOOL_CHECK_LABELS] ?? id,
      ...stat,
      passRate: percent(stat.passed, stat.total),
    })),
    byPromptCheck: [...byPromptCheck.entries()].map(([id, stat]) => ({
      check: id,
      label: CHECK_LABELS[id as keyof typeof CHECK_LABELS] ?? id,
      ...stat,
      passRate: percent(stat.passed, stat.total),
    })),
    results,
  };
}

function printReport(report: ReturnType<typeof buildReport>): void {
  console.log('');
  console.log(`模型 ${report.provider} / ${report.model}`);
  console.log('');
  console.log(`${pad('用例', 28)}${pad('期望', 14)}${pad('实际', 22)}${pad('耗时', 9)}失败项`);

  for (const result of report.results) {
    const failed = [...result.toolChecks, ...result.promptChecks].filter((check) => !check.passed);
    const verdict = result.error ? 'ERR' : failed.length === 0 ? '✅' : '❌';
    const tail = result.error
      ? result.error.slice(0, 50)
      : failed
          .map((check) => {
            const label =
              TOOL_CHECK_LABELS[check.id as keyof typeof TOOL_CHECK_LABELS] ??
              (CHECK_LABELS as Record<string, string>)[check.id] ??
              check.id;
            return `${label}(${check.detail ?? ''})`;
          })
          .join('；');
    console.log(
      `${pad(result.caseId, 28)}${pad(result.want ?? '不调', 14)}${pad(formatCalls(result.calls), 22)}${pad(`${result.latencyMs}ms`, 9)}${verdict} ${tail}`,
    );
  }

  console.log('');
  console.log('工具判据');
  for (const row of report.byToolCheck) {
    console.log(`  ${pad(row.label, 18)}${pad(row.passRate, 6)}  ${row.passed}/${row.total}`);
  }

  console.log('');
  console.log('回复结构（工具轮之后）');
  for (const row of report.byPromptCheck) {
    console.log(`  ${pad(row.label, 18)}${pad(row.passRate, 6)}  ${row.passed}/${row.total}`);
  }

  console.log('');
  console.log(`总体：${report.passRate}（${report.totals.passed}/${report.totals.runs}），错误 ${report.totals.errored} 条`);
}

describe('工具选择评测', () => {
  it(
    '跑完全部工具用例并输出报告',
    async () => {
      const onlyCase = (process.env.EVAL_CASE ?? '').trim();
      const repeat = Math.max(1, Number(process.env.EVAL_REPEAT ?? 1) || 1);
      const concurrency = Math.max(1, Number(process.env.EVAL_CONCURRENCY ?? 2) || 2);
      const dry = process.env.EVAL_DRY === '1';

      const cases = onlyCase
        ? TOOL_CASES.filter((item) => item.id.includes(onlyCase))
        : TOOL_CASES;

      if (cases.length === 0) {
        console.log('没有匹配的用例，检查 EVAL_CASE');
        return;
      }

      const distribution = toolCaseSummary()
        .map((row) => `${row.want ?? '不调'}:${row.count}`)
        .join(' ');
      console.log(`用例 ${cases.length} 条（${distribution}），重复 ${repeat} 次，并发 ${concurrency}`);

      if (dry) {
        for (const item of cases) {
          const messages = buildChatMessages({
            material: item.material ?? null,
            language: item.language,
            history: item.history ?? [],
            userText: item.userText,
            tools: true,
          });
          console.log(`\n[${item.id}] ${item.note}`);
          console.log(`  期望：${item.want ?? '不调任何工具'}；system 长度 ${messages[0].content.length}`);
        }
        console.log('\nEVAL_DRY=1，未发起真实调用');
        return;
      }

      const metrics = new MetricsService();
      const llm = new LlmService(configStub, metrics);
      if (!llm.serverKeyConfigured) {
        throw new Error('没有找到 LLM_API_KEY，请先在 server/.env 里配好密钥');
      }

      const store = new MemoryVocabStore();
      // 用真实的 EmbeddingService：配了向量服务就顺手验证语义那条路，没配就退回按时间
      const embedder = new EmbeddingService(configStub);
      const tools = new ToolsService(
        [
          new LookupWordTool(),
          new SaveVocabTool(store, embedder),
          new ListVocabTool(store, embedder),
          new MarkReviewedTool(store),
        ],
        metrics,
      );

      const startedAt = new Date().toISOString();
      const tasks = cases.flatMap((item) =>
        Array.from({ length: repeat }, (_, index) => ({ item, sample: index + 1 })),
      );

      const results: RunResult[] = new Array(tasks.length);
      let cursor = 0;
      const runners = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
        while (cursor < tasks.length) {
          const index = cursor;
          cursor += 1;
          const { item, sample } = tasks[index];
          try {
            results[index] = await runOne(item, sample, llm, tools, store);
          } catch (error) {
            results[index] = {
              caseId: item.id,
              note: item.note,
              want: item.want,
              sample,
              calls: [],
              toolChecks: [],
              promptChecks: [],
              reply: '',
              latencyMs: 0,
              error: error instanceof Error ? error.message : String(error),
            };
          }
        }
      });
      await Promise.all(runners);

      const report = buildReport(results, llm.defaultProvider, modelOf(llm), startedAt);
      printReport(report);

      mkdirSync(REPORT_DIR, { recursive: true });
      const stamp = startedAt.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
      const file = resolve(REPORT_DIR, `${stamp}-tools.json`);
      writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
      console.log(`\n完整回复已写入 ${file}`);
    },
    30 * 60 * 1000,
  );
});

/** 报告里要写清跑的是哪个模型；LlmService 不对外暴露模型名，从 env 复述一次 */
function modelOf(llm: LlmService): string {
  return (process.env.LLM_MODEL ?? '').trim() || `${llm.defaultProvider} 默认`;
}