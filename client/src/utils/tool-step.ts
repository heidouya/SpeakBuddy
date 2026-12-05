import type { ReviewPhase, ToolStep } from '@/types/chat'

/** 复习阶段 → 时间线上的短标签；idle/done 不显示阶段 */
const PHASE_LABELS: Partial<Record<ReviewPhase, string>> = {
  fetch: '取词',
  drill: '带练',
  record: '回写',
}

/** 工具名 → 界面上的人话动作；没登记过的工具退回到通用文案 */
const TOOL_LABELS: Record<string, string> = {
  lookup_word: '查词',
  save_vocab: '记入生词本',
  list_vocab: '复习生词',
  mark_reviewed: '记录复习反馈',
  practice_scenario: '取情景卡',
  lookup_online: '在线查词',
}

/** 只按工具名取动作文案；报告等没有完整步骤对象的场景用 */
export function toolNameLabel(name: string): string {
  return TOOL_LABELS[name] ?? '工具调用'
}

const OUTCOME_LABELS: Record<ToolStep['outcome'], string> = {
  ok: '完成',
  miss: '未找到',
  error: '失败',
}

/** 拼成过程时间线里的一句短状态，例如「查词 borrow」 */
export function toolStepLabel(step: ToolStep): string {
  const action = toolNameLabel(step.name)
  const word = step.args.word ? ` ${step.args.word}` : ''
  return `${action}${word}`
}

export function toolStepOutcomeLabel(outcome: ToolStep['outcome']): string {
  return OUTCOME_LABELS[outcome]
}

/** 复习阶段标签；非复习步骤返回空串，不占位置 */
export function toolStepPhaseLabel(phase: ReviewPhase): string {
  return PHASE_LABELS[phase] ?? ''
}
