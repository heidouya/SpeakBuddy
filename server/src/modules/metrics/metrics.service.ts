import { Injectable } from '@nestjs/common';
import type { LlmProviderId } from '../llm/llm.providers.js';
import type {
  LlmCallOutcome,
  LlmCallTrace,
  LlmLatencySummary,
  LlmMetricsSnapshot,
  ToolCallOutcome,
  ToolCallTrace,
  ToolMetricsSummary,
} from './metrics.types.js';

/** 内存里留多少条流水；够定位「刚才发生了什么」，又不至于把进程吃胖 */
const MAX_TRACES = 200;
/** 接口默认回吐最近多少条 */
const RECENT_SIZE = 20;
/** 工具调用比模型调用便宜得多，留少一点也够看 */
const MAX_TOOL_TRACES = 100;
const RECENT_TOOL_SIZE = 10;

/**
 * 极简的可观测性：进程内环形缓冲 + 聚合快照。
 *
 * 刻意不引 Prometheus、不落盘：这是个单实例的小服务，
 * 需要的只是「出问题时能说清刚才试了几次、换没换厂商、慢在哪一段」。
 * 进程重启即清零，和会话、材料的行为一致。
 */
@Injectable()
export class MetricsService {
  private readonly startedAt = Date.now();
  private traces: LlmCallTrace[] = [];
  private toolTraces: ToolCallTrace[] = [];
  /** 被限流拦掉的请求数，单独计数：它没有发起模型调用，不该混进 byCode */
  private rateLimited = 0;

  record(trace: LlmCallTrace): void {
    this.traces.push(trace);
    if (this.traces.length > MAX_TRACES) {
      this.traces.shift();
    }
  }

  /** 每次工具执行完调一次，由工具注册表统一记账 */
  recordTool(trace: ToolCallTrace): void {
    this.toolTraces.push(trace);
    if (this.toolTraces.length > MAX_TOOL_TRACES) {
      this.toolTraces.shift();
    }
  }

  /** 限流守卫每次拦截都调一次 */
  noteRateLimited(): void {
    this.rateLimited += 1;
  }

  /** 清空统计，测试与「重置」按钮用 */
  reset(): void {
    this.traces = [];
    this.toolTraces = [];
    this.rateLimited = 0;
  }

  snapshot(): LlmMetricsSnapshot {
    const traces = this.traces;
    const byOutcome: Record<LlmCallOutcome, number> = { ok: 0, error: 0, aborted: 0 };
    const byCode: Record<string, number> = {};
    const byProvider: Partial<Record<LlmProviderId, number>> = {};
    let fallbackCount = 0;

    for (const trace of traces) {
      byOutcome[trace.outcome] += 1;
      if (trace.code) {
        byCode[trace.code] = (byCode[trace.code] ?? 0) + 1;
      }
      if (trace.fallback) {
        fallbackCount += 1;
      }
      for (const provider of trace.providers) {
        byProvider[provider] = (byProvider[provider] ?? 0) + 1;
      }
    }

    const total = traces.length;

    return {
      startedAt: this.startedAt,
      at: Date.now(),
      total,
      byOutcome,
      byCode,
      byProvider,
      /** 走到第二家及以后的请求数，以及它占总数的比例 */
      fallback: {
        count: fallbackCount,
        // 保留三位小数就够了，百分比展示交给前端
        rate: total === 0 ? 0 : Math.round((fallbackCount / total) * 1000) / 1000,
      },
      rateLimited: this.rateLimited,
      latency: {
        firstToken: summarize(traces.map((trace) => trace.firstTokenMs)),
        total: summarize(traces.map((trace) => trace.totalMs)),
      },
      tools: this.toolSummary(),
      recent: traces.slice(-RECENT_SIZE),
    };
  }

  /** 工具那一段的聚合：次数、结局、每个工具各调了多少次、耗时分位 */
  private toolSummary(): ToolMetricsSummary {
    const traces = this.toolTraces;
    const byOutcome: Record<ToolCallOutcome, number> = { ok: 0, miss: 0, error: 0 };
    const byTool: Record<string, number> = {};

    for (const trace of traces) {
      byOutcome[trace.outcome] += 1;
      byTool[trace.tool] = (byTool[trace.tool] ?? 0) + 1;
    }

    return {
      total: traces.length,
      byOutcome,
      byTool,
      latency: summarize(traces.map((trace) => trace.ms)),
      recent: traces.slice(-RECENT_TOOL_SIZE),
    };
  }
}

/** 只统计有值的样本：非流式没有首字耗时，不能当 0 混进去 */
function summarize(values: Array<number | undefined>): LlmLatencySummary {
  const numbers = values.filter((value): value is number => typeof value === 'number');
  if (numbers.length === 0) {
    return { count: 0, p50: 0, p95: 0, max: 0 };
  }

  const sorted = [...numbers].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1],
  };
}

/** 最近秩法：样本少的时候比插值更好解释——报的数一定是真实测到过的某一个 */
function percentile(sorted: number[], ratio: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil(ratio * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}