import { request } from './http'
import type { ScenarioCard } from '@/types/scenario'

/** 开启或切换一个角色扮演情景；传 free 回到自由对话；custom 为自由文本自定义情景 */
export function startScenario(options: {
  topic?: string
  custom?: string
  free?: boolean
}): Promise<{ scenario: ScenarioCard | null }> {
  return request('/chat/scenario', { method: 'POST', body: options })
}

/** 给本轮练习出一段简短小结；只读历史，不写回会话上下文 */
export function requestWrapup(language: string): Promise<{ summary: string }> {
  return request('/chat/wrapup', { method: 'POST', body: { language } })
}
