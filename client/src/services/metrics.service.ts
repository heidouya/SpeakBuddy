import { request } from './http'
import type { LlmMetricsSnapshot } from '@/types/metrics'

/**
 * 读一次运行指标。
 * 后端配了 METRICS_TOKEN 时要求带令牌，所以在界面上允许人手填一次；
 * 令牌只放 sessionStorage，关掉标签页就没了。
 */
const TOKEN_KEY = 'speakbuddy.metricsToken'

export function savedMetricsToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveMetricsToken(token: string): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token)
    } else {
      sessionStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    // 隐私模式下 sessionStorage 可能不可写，忽略即可，本次仍能用
  }
}

export function fetchMetrics(token = savedMetricsToken()): Promise<LlmMetricsSnapshot> {
  const query = token ? `?token=${encodeURIComponent(token)}` : ''
  return request<LlmMetricsSnapshot>(`/metrics${query}`)
}