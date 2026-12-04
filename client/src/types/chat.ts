import type { LanguageCode } from './language'

/** 对话消息模型，用户与陪练共用一套结构 */
export type MessageRole = 'user' | 'assistant'

export interface ChatMessage {
  /** 前端本地唯一 id，用于列表渲染的 key */
  id: string
  role: MessageRole
  text: string
  /** 毫秒时间戳，后续做消息分组或持久化时用得上 */
  createdAt: number
  /** 这条回复所属的练习语种，译文请求时回传给后端做源语言提示 */
  language?: LanguageCode
  /** 懒加载的中文译文；未请求过为 undefined，只存内存 */
  translation?: string
  /** 译文请求中 */
  translating?: boolean
  /** 译文失败信息，重试时清掉 */
  translationError?: string
}

export function createMessage(
  role: MessageRole,
  text: string,
  language?: LanguageCode,
): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role,
    text,
    createdAt: Date.now(),
    language,
  }
}

/** POST /api/chat/message 的请求体 */
export interface SendMessagePayload {
  /** 首次对话不传，后端新建会话后返回 */
  sessionId?: string
  text: string
  /** 本次练习语种，不传后端按英语处理 */
  language?: LanguageCode
}

/** POST /api/chat/message 的响应 */
export interface SendMessageResponse {
  sessionId: string
  reply: string
}