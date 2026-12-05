/**
 * 工具链 trace 给界面看的那一点点参数。
 *
 * 工具调用的完整参数与返回正文是回填给模型的内部细节，不该整包推给前端；
 * 这里只挑能拼成一句人话状态的短字段（查到哪个词、给了什么反馈档位），
 * 长句、原始 JSON 一律不下发。
 */
export interface ToolStepArgs {
  /** 词条词形；用于「正在查词 borrow…」这类状态文案 */
  word?: string
  /** mark_reviewed 的反馈档位：known / unsure / unknown */
  result?: string
}

/** 落库到助手消息上的一条工具轨迹：只存结构与安全短参数，不存整句与返回正文 */
export interface StoredToolStep {
  /** 本轮回复内的步骤序号，从 1 开始 */
  step: number
  name: string
  outcome: 'ok' | 'miss' | 'error'
  ms: number
  /** 编排计划当前阶段；自由对话为 idle */
  phase: string
  args: ToolStepArgs
}

/** 从工具调用参数里挑安全可展示的短字段；解析失败就返回空对象，不报错 */
export function safeToolArgs(raw: string): ToolStepArgs {
  const out: ToolStepArgs = {}

  let parsed: Record<string, unknown>
  try {
    parsed = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {}
  } catch {
    return out
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return out
  }

  const word = typeof parsed.word === 'string' ? parsed.word.trim() : ''
  if (word) {
    out.word = word.slice(0, 40)
  }

  const result = typeof parsed.result === 'string' ? parsed.result.trim() : ''
  if (result) {
    out.result = result.slice(0, 12)
  }

  return out
}
