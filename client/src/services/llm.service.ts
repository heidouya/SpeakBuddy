import { request } from './http'
import type { LlmConfigResponse, LlmKeySettings, VerifyKeyResponse } from '@/types/llm'

/** 设置面板要用的公开配置：可选的厂商、默认厂商、站点有没有自带密钥 */
export function fetchLlmConfig(): Promise<LlmConfigResponse> {
  return request<LlmConfigResponse>('/llm/config')
}

/** 拿访客的密钥实际调一次模型，成功才保存 */
export function verifyLlmKey(payload: LlmKeySettings): Promise<VerifyKeyResponse> {
  return request<VerifyKeyResponse>('/llm/verify', {
    method: 'POST',
    body: payload,
  })
}