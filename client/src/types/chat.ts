/** 对话消息模型，用户与陪练共用一套结构 */
export type MessageRole = 'user' | 'assistant'

export interface ChatMessage {
  /** 前端本地唯一 id，用于列表渲染的 key */
  id: string
  role: MessageRole
  text: string
  /** 毫秒时间戳，后续做消息分组或持久化时用得上 */
  createdAt: number
}

export function createMessage(role: MessageRole, text: string): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role,
    text,
    createdAt: Date.now(),
  }
}