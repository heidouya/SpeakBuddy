import { describe, expect, it } from 'vitest';
import {
  activeStep,
  applyToolResult,
  detectPlanKind,
  isToolAllowed,
  planPhase,
  planStepLabel,
  startPlan,
} from './planner.js';

/**
 * 通用编排 planner：意图识别、步骤放行、失败收尾都在这里钉死，
 * 不依赖真实模型；自由对话不收紧工具，复习链按「取词 → 带练 → 回写」推进。
 */
describe('detectPlanKind', () => {
  it('认出各语种的复习说法', () => {
    expect(detectPlanKind("Let's review the words I saved", 'en')).toBe('review');
    expect(detectPlanKind('単語を復習したい', 'ja')).toBe('review');
    expect(detectPlanKind('帮我复习一下生词', 'zh')).toBe('review');
    expect(detectPlanKind('복습하고 싶어요', 'ko')).toBe('review');
  });

  it('查词义、存词、闲聊不算复习意图', () => {
    expect(detectPlanKind('What does serendipity mean?', 'en')).toBe('free');
    expect(detectPlanKind('Please save this word for me', 'en')).toBe('free');
    expect(detectPlanKind('How was your weekend?', 'en')).toBe('free');
  });
});

describe('自由对话计划', () => {
  it('不收紧工具，也不被工具结果推进', () => {
    const free = startPlan('free');
    expect(isToolAllowed(free, 'mark_reviewed')).toBe(true);
    expect(isToolAllowed(free, 'list_vocab')).toBe(true);
    expect(planPhase(free)).toBe('idle');
    expect(planStepLabel(free)).toBe('');

    const next = applyToolResult(free, 'list_vocab', 'ok');
    expect(next).toBe(free);
  });
});

describe('复习链计划', () => {
  it('起步在取词：只能取词或查词，不能先回写', () => {
    const plan = startPlan('review');
    expect(activeStep(plan)?.id).toBe('fetch');
    expect(isToolAllowed(plan, 'list_vocab')).toBe(true);
    expect(isToolAllowed(plan, 'lookup_word')).toBe(true);
    expect(isToolAllowed(plan, 'mark_reviewed')).toBe(false);
    expect(planStepLabel(plan)).toBe('取词');
  });

  it('取词成功进入带练；空本或失败直接收尾', () => {
    const ok = applyToolResult(startPlan('review'), 'list_vocab', 'ok');
    expect(planPhase(ok)).toBe('drill');
    expect(isToolAllowed(ok, 'mark_reviewed')).toBe(true);
    expect(isToolAllowed(ok, 'list_vocab')).toBe(true);

    for (const outcome of ['miss', 'error'] as const) {
      const done = applyToolResult(startPlan('review'), 'list_vocab', outcome);
      expect(planPhase(done)).toBe('done');
      expect(done.finished).toBe(true);
      expect(isToolAllowed(done, 'list_vocab')).toBe(false);
      expect(isToolAllowed(done, 'mark_reviewed')).toBe(false);
    }
  });

  it('回写成功进入收尾；回写失败退回带练', () => {
    const drill = applyToolResult(startPlan('review'), 'list_vocab', 'ok');

    const record = applyToolResult(drill, 'mark_reviewed', 'ok');
    expect(planPhase(record)).toBe('record');
    expect(isToolAllowed(record, 'mark_reviewed')).toBe(true);
    expect(isToolAllowed(record, 'list_vocab')).toBe(false);
    expect(isToolAllowed(record, 'lookup_word')).toBe(false);

    const back = applyToolResult(drill, 'mark_reviewed', 'miss');
    expect(planPhase(back)).toBe('drill');
  });

  it('查词不改变复习阶段', () => {
    const drill = applyToolResult(startPlan('review'), 'list_vocab', 'ok');
    const next = applyToolResult(drill, 'lookup_word', 'ok');
    expect(planPhase(next)).toBe('drill');
  });

  it('已收尾的计划不再被推进', () => {
    const done = applyToolResult(startPlan('review'), 'list_vocab', 'miss');
    const next = applyToolResult(done, 'mark_reviewed', 'ok');
    expect(next).toBe(done);
  });
});
