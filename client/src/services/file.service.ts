import { request } from './http'
import type { UploadMaterialResult } from '@/types/material'

/** 上传学习材料，解析出的文本会挂到会话上；sessionId 为空时后端新建会话 */
export function uploadMaterial(file: File, sessionId?: string): Promise<UploadMaterialResult> {
  const form = new FormData()
  form.append('file', file)
  if (sessionId) {
    form.append('sessionId', sessionId)
  }

  return request<UploadMaterialResult>('/files/upload', { method: 'POST', body: form })
}

/** 清空当前会话的材料，对话历史保留 */
export function clearMaterial(sessionId: string): Promise<{ sessionId: string }> {
  return request<{ sessionId: string }>(`/files/material/${sessionId}`, { method: 'DELETE' })
}