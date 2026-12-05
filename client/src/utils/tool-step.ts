import type { ToolStep } from '@/types/chat'

/** 工具名 → 界面上的人话动作；没登记过的工具退回到通用文案 */
const TOOL_LABELS: Record<string, string> = {
  lookup_word: '查词',
  save_vocab: '记入生词本',
  list_vocab: '复习生词',
  mark_reviewed: '记录复习反馈',
}

const OUTCOME_LABELS: Record<ToolStep['outcome'], string> = {
  ok: '完成',
  miss: '未找到',
  error: '失败',
}

/** 拼成过程时间线里的一句短状态，例如「查词 borrow」 */
export function toolStepLabel(step: ToolStep): string {
  const action = TOOL_LABELS[step.name] ?? '工具调用'
  const word = step.args.word ? ` ${step.args.word}` : ''
  return `${action}${word}`
}

export function toolStepOutcomeLabel(outcome: ToolStep['outcome']): string {
  return OUTCOME_LABELS[outcome]
}
