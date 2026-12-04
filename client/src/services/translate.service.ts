import { request } from './http'
import type { LanguageCode } from '@/types/language'

/** POST /api/chat/translate 的请求体 */
export interface TranslatePayload {
  text: string
  language?: LanguageCode
}

/** POST /api/chat/translate 的响应 */
export interface TranslateResponse {
  translation: string
}

/** 把一条 Buddy 回复直译成中文；只在用户点击译文按钮时调用 */
export function translateReply(payload: TranslatePayload): Promise<TranslateResponse> {
  return request<TranslateResponse>('/chat/translate', {
    method: 'POST',
    body: payload,
  })
}
