import { request } from './http'
import type { PracticeReport } from '@/types/report'

/** 读本轮练习的复盘报告：轮次、工具轨迹分布、不熟词条；只读 */
export function fetchReport(sessionId: string): Promise<PracticeReport> {
  const query = new URLSearchParams({ sessionId })
  return request<PracticeReport>(`/chat/report?${query.toString()}`)
}
