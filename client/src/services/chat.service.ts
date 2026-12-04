import { request } from './http'
import type { SendMessagePayload, SendMessageResponse } from '@/types/chat'

/** 把用户这句话发给后端，拿回陪练的英文回复 */
export function sendMessage(payload: SendMessagePayload): Promise<SendMessageResponse> {
  return request<SendMessageResponse>('/chat/message', {
    method: 'POST',
    body: payload,
  })
}