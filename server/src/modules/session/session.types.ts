/** 一点对话内容，用户与陪练共用 */
export type TurnRole = 'user' | 'assistant'

export interface ChatTurn {
  role: TurnRole
  content: string
  createdAt: number
}

/** 一次练习会话。最小版只放内存，重启即失效，后续换 Redis / 数据库时接口不变 */
export interface ChatSession {
  id: string
  createdAt: number
  updatedAt: number
  /** 用户上传材料的纯文本；未上传或已清空时为 null */
  material: string | null
  /** 对话历史，按时间先后排列 */
  turns: ChatTurn[]
}