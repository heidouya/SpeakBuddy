import { MetricsService } from './metrics.service.js';
import type { LlmCallTrace } from './metrics.types.js';

function trace(overrides: Partial<LlmCallTrace> = {}): LlmCallTrace {
  return {
    at: Date.now(),
    kind: 'chat',
    outcome: 'ok',
    providers: ['deepseek'],
    attempts: 1,
    fallback: false,
    totalMs: 500,
    ...overrides,
  };
}

describe('MetricsService', () => {
  it('没有任何调用时给出空快照，而不是 null 或除零', () => {
    const snapshot = new MetricsService().snapshot();

    expect(snapshot.total).toBe(0);
    expect(snapshot.byOutcome).toEqual({ ok: 0, error: 0, aborted: 0 });
    expect(snapshot.byCode).toEqual({});
    expect(snapshot.fallback.rate).toBe(0);
    expect(snapshot.latency.firstToken).toEqual({ count: 0, p50: 0, p95: 0, max: 0 });
  });

  it('按结局、错误码、厂商分别计数', () => {
    const metrics = new MetricsService();
    metrics.record(trace());
    metrics.record(trace({ outcome: 'error', code: 'llm_rate_limited' }));
    metrics.record(trace({ outcome: 'error', code: 'llm_rate_limited' }));
    metrics.record(trace({ providers: ['deepseek', 'moonshot'], attempts: 2, fallback: true }));

    const snapshot = metrics.snapshot();

    expect(snapshot.total).toBe(4);
    expect(snapshot.byOutcome).toEqual({ ok: 2, error: 2, aborted: 0 });
    expect(snapshot.byCode).toEqual({ llm_rate_limited: 2 });
    expect(snapshot.byProvider).toEqual({ deepseek: 4, moonshot: 1 });
    expect(snapshot.fallback).toEqual({ count: 1, rate: 0.25 });
  });

  it('首字耗时只统计有值的样本，非流式不能当 0 混进去', () => {
    const metrics = new MetricsService();
    metrics.record(trace({ kind: 'stream', firstTokenMs: 200 }));
    metrics.record(trace({ kind: 'stream', firstTokenMs: 400 }));
    metrics.record(trace({ kind: 'chat' }));

    const snapshot = metrics.snapshot();

    expect(snapshot.latency.firstToken.count).toBe(2);
    expect(snapshot.latency.firstToken.p50).toBe(200);
    expect(snapshot.latency.firstToken.max).toBe(400);
    expect(snapshot.latency.total.count).toBe(3);
  });

  it('分位数取真实样本值，不做插值', () => {
    const metrics = new MetricsService();
    for (const value of [100, 200, 300, 400]) {
      metrics.record(trace({ totalMs: value }));
    }

    const { total } = metrics.snapshot().latency;

    expect(total.p50).toBe(200);
    expect(total.p95).toBe(400);
    expect(total.max).toBe(400);
  });

  it('只留最近 200 条，recent 只回吐 20 条', () => {
    const metrics = new MetricsService();
    for (let index = 0; index < 205; index += 1) {
      metrics.record(trace({ chars: index }));
    }

    const snapshot = metrics.snapshot();

    expect(snapshot.total).toBe(200);
    expect(snapshot.recent).toHaveLength(20);
    // 最旧的第一条已经被挤掉，留下的从 5 开始
    expect(snapshot.recent[0].chars).toBe(185);
    expect(snapshot.recent.at(-1)?.chars).toBe(204);
  });

  it('reset 之后重新计数', () => {
    const metrics = new MetricsService();
    metrics.record(trace());
    metrics.reset();

    expect(metrics.snapshot().total).toBe(0);
  });

  it('限流拦截单独计数，不混进调用总数和错误码', () => {
    const metrics = new MetricsService();
    metrics.record(trace());
    metrics.noteRateLimited();
    metrics.noteRateLimited();

    const snapshot = metrics.snapshot();

    expect(snapshot.rateLimited).toBe(2);
    expect(snapshot.total).toBe(1);
    expect(snapshot.byCode).toEqual({});
  });
});