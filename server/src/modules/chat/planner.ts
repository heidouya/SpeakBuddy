import type { LanguageCode } from './chat.prompt.js';

/**
 * 轻量通用编排 planner。
 *
 * 把「一条多步练习链该先做什么、这一步允许动哪些工具」抽成计划步骤，
 * 复习链是目前唯一落地的骨架；自由对话不收紧工具。
 *
 * 计划是按意图识别出来的静态骨架（取词 → 带练 → 回写），不是模型当场
 * 生成的步骤清单；以后要让模型提议步骤，再在这一层加「计划生成」，
 * 工具放行 / 推进 / 收尾这套纯函数可以直接复用。
 */

/** 计划类型：自由对话不编排；review 走复习短链 */
export type PlanKind = 'free' | 'review';

/** 步骤状态：待开始 / 进行中 / 完成 / 跳过（失败提前收尾） */
export type StepStatus = 'pending' | 'active' | 'done' | 'skipped';

/** 对外线格式沿用的阶段标识，兼容前端时间线标签 */
export type PlanPhase = 'idle' | 'fetch' | 'drill' | 'record' | 'done';

export interface PlanStep {
  /** 步骤标识，同时映射到对外 phase */
  id: Exclude<PlanPhase, 'idle' | 'done'>;
  /** 界面展示的步骤名 */
  label: string;
  /** 这一步允许执行的工具 */
  allowedTools: string[];
  status: StepStatus;
}

export interface Plan {
  kind: PlanKind;
  steps: PlanStep[];
  /** 链已收尾：不再放行任何工具 */
  finished: boolean;
}

/** 复习链骨架：取词 → 带练 → 回写 */
const REVIEW_SKELETON: Array<Omit<PlanStep, 'status'>> = [
  { id: 'fetch', label: '取词', allowedTools: ['list_vocab', 'lookup_word'] },
  { id: 'drill', label: '带练', allowedTools: ['list_vocab', 'lookup_word', 'mark_reviewed'] },
  { id: 'record', label: '回写', allowedTools: ['mark_reviewed'] },
];

/** 复习意图关键词：按语种给一组粗匹配，只用来决定「要不要进复习链」 */
const REVIEW_KEYWORDS: Record<LanguageCode, string[]> = {
  en: ['review', 'practise', 'practice', 'go over', 'saved words', 'my vocabulary', 'what did i save'],
  ja: ['復習', '復習したい', '単語', '覚えた'],
  zh: ['复习', '温习', '生词', '记过的词', '存过的词'],
  ko: ['복습', '단어', '저장한'],
  fr: ['réviser', 'révision', 'mes mots', 'vocabulaire'],
  de: ['wiederholen', 'vokabeln', 'meine wörter'],
};

/** 学习者这句话是不是在要求复习；查词义、存词不算复习意图 */
export function detectPlanKind(text: string, language: LanguageCode): PlanKind {
  const haystack = text.trim().toLowerCase();
  if (!haystack) {
    return 'free';
  }
  const isReview = REVIEW_KEYWORDS[language].some((keyword) =>
    haystack.includes(keyword.toLowerCase()),
  );
  return isReview ? 'review' : 'free';
}

/** 按类型起一份计划；自由对话没有步骤、不收紧 */
export function startPlan(kind: PlanKind): Plan {
  if (kind === 'free') {
    return { kind, steps: [], finished: false };
  }
  const steps: PlanStep[] = REVIEW_SKELETON.map((step, index) => ({
    ...step,
    status: index === 0 ? 'active' : 'pending',
  }));
  return { kind, steps, finished: false };
}

/** 当前进行中的步骤；自由对话 / 已收尾返回 undefined */
export function activeStep(plan: Plan): PlanStep | undefined {
  if (plan.kind === 'free' || plan.finished) {
    return undefined;
  }
  return plan.steps.find((step) => step.status === 'active');
}

/** 当前阶段这个工具能不能执行；自由对话不收紧，收尾后一律不放行 */
export function isToolAllowed(plan: Plan, toolName: string): boolean {
  if (plan.kind === 'free') {
    return true;
  }
  const active = activeStep(plan);
  if (!active) {
    return false;
  }
  return active.allowedTools.includes(toolName);
}

/** 复制一份步骤，避免改到调用方持有的计划 */
function cloneSteps(steps: PlanStep[]): PlanStep[] {
  return steps.map((step) => ({ ...step }));
}

/**
 * 观察一次工具调用的结局，推进计划。
 * 纯函数：不改入参，返回新 plan；工具失败 / 空本就提前收尾，不硬走后面的步骤。
 */
export function applyToolResult(
  plan: Plan,
  toolName: string,
  outcome: 'ok' | 'miss' | 'error',
): Plan {
  if (plan.kind === 'free' || plan.finished) {
    return plan;
  }

  const steps = cloneSteps(plan.steps);

  if (toolName === 'list_vocab') {
    const fetch = steps.find((step) => step.id === 'fetch');
    const drill = steps.find((step) => step.id === 'drill');
    const record = steps.find((step) => step.id === 'record');

    if (outcome === 'ok') {
      // 取到词：进入带练
      if (fetch) fetch.status = 'done';
      if (drill) drill.status = 'active';
      return { kind: plan.kind, steps, finished: false };
    }
    // 空本或取词失败：没有可练的词，直接收尾，别让模型假装在复习
    if (fetch) fetch.status = outcome === 'miss' ? 'skipped' : 'skipped';
    if (drill) drill.status = 'skipped';
    if (record) record.status = 'skipped';
    return { kind: plan.kind, steps, finished: true };
  }

  if (toolName === 'mark_reviewed') {
    const drill = steps.find((step) => step.id === 'drill');
    const record = steps.find((step) => step.id === 'record');

    if (outcome === 'ok') {
      // 回写完成就是链的最后一步，下一步模型该收尾回答
      if (drill) drill.status = 'done';
      if (record) record.status = 'active';
      return { kind: plan.kind, steps, finished: false };
    }
    // 回写失败退回带练，不推进
    return { kind: plan.kind, steps, finished: false };
  }

  // lookup_word / save_vocab 不改变复习阶段
  return plan;
}

/** 对外线格式阶段：自由对话 idle，收尾 done，否则取当前步骤标识 */
export function planPhase(plan: Plan): PlanPhase {
  if (plan.kind === 'free') {
    return 'idle';
  }
  if (plan.finished) {
    return 'done';
  }
  return activeStep(plan)?.id ?? 'done';
}

/** 当前步骤的展示名；非复习 / 收尾返回空串，前端不占位置 */
export function planStepLabel(plan: Plan): string {
  return activeStep(plan)?.label ?? '';
}
