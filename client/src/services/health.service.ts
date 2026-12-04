import { request } from './http'
import type { HealthStatus } from '@/types/health'

/** 探测后端是否可用 */
export function fetchHealth(): Promise<HealthStatus> {
  return request<HealthStatus>('/health')
}