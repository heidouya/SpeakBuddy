import { request } from './http'
import type { VocabListResponse } from '@/types/vocab'

/**
 * 读这个会话的生词本。
 *
 * 只读：词条是模型在对话里用 save_vocab 工具存进去的，
 * 界面上只负责「看得见」和「记得住长什么样」。
 */
export function fetchVocab(sessionId: string, limit = 50): Promise<VocabListResponse> {
  const query = new URLSearchParams({ sessionId, limit: String(limit) })
  return request<VocabListResponse>(`/vocab?${query.toString()}`)
}