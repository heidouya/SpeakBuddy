import type { StoredToolStep } from '../chat/trace.js'

/** 一点对话内容，用户与陪练共用 */
export type TurnRole = 'user' | 'assistant'

export interface ChatTurn {
  role: TurnRole
  content: string
  createdAt: number
  /** 助手这一轮走过的工具轨迹；用户消息与无工具回复为空 */
  toolCalls?: StoredToolStep[]
}

/** 挂在会话上的材料：只存解析后的正文与元信息，原始二进制不落库 */
export interface SessionMaterial {
  /** 原始文件名；未上传或已清空时为 null */
  name: string | null
  /** 文件扩展名（含点），如 `.txt`；未上传时为 null */
  kind: string | null
  /** 解析后的纯文本（已截断到上限）；未上传或已清空时为 null */
  text: string | null
  /** 上传时间戳（ms）；未上传或已清空时为 null */
  uploadedAt: number | null
}

/** 空材料的统一形状，避免各处自己造四个 null */
export const EMPTY_MATERIAL: SessionMaterial = {
  name: null,
  kind: null,
  text: null,
  uploadedAt: null,
}

/** 挂在会话上的角色扮演情景卡；运行时状态，不落库，重启后复位为自由对话 */
export interface SessionScenario {
  id: string
  title: string
  situation: string
  learnerRole: string
  buddyRole: string
  goal: string
}

/** 一次练习会话。配了 DATABASE_URL 落 Postgres，没配走进程内存，两个实现对外行为一致 */
export interface ChatSession {
  id: string
  createdAt: number
  updatedAt: number
  material: SessionMaterial
  /** 早期对话的滚动摘要；没有可压缩的历史时为 null */
  summary: string | null
  /** 上次摘要已吸收的过时对话条数；用来判断是否又攒够一批新对话值得重算，没有摘要时为 null */
  summaryUpTo: number | null
  /** 当前进行中的角色扮演情景；自由对话时为 null */
  scenario: SessionScenario | null
  /** 对话历史，按时间先后排列 */
  turns: ChatTurn[]
}
