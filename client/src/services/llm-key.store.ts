import type { LlmKeySettings, LlmProviderId } from '@/types/llm'

/**
 * 访客自带密钥的本地存取。
 *
 * 独立成一个小模块而不是放进 http.ts：
 * http 要读密钥加请求头，llm 服务又要用 http 发请求，放一起会绕成循环依赖。
 * 密钥只存 localStorage，不上报后端、不写 Cookie，换浏览器就要重新填。
 */
const STORAGE_KEY = 'speakbuddy:llm-key'

export const LLM_KEY_HEADER = 'X-LLM-Key'
export const LLM_PROVIDER_HEADER = 'X-LLM-Provider'

const PROVIDER_IDS: LlmProviderId[] = ['deepseek', 'moonshot', 'dashscope', 'zhipu', 'openai']

function isProviderId(value: unknown): value is LlmProviderId {
  return typeof value === 'string' && (PROVIDER_IDS as string[]).includes(value)
}

/** 读本地密钥；数据被改坏或清空时返回 null，不让页面崩 */
export function loadStoredKey(): LlmKeySettings | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<LlmKeySettings>
    if (!isProviderId(parsed.provider) || typeof parsed.apiKey !== 'string' || !parsed.apiKey) {
      return null
    }
    return { provider: parsed.provider, apiKey: parsed.apiKey }
  } catch {
    return null
  }
}

export function saveStoredKey(settings: LlmKeySettings): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

export function clearStoredKey(): void {
  window.localStorage.removeItem(STORAGE_KEY)
}

/** 每次请求现读一次，避免内存里留一份密钥副本 */
export function llmRequestHeaders(): Record<string, string> {
  const settings = loadStoredKey()
  if (!settings) {
    return {}
  }
  return {
    [LLM_KEY_HEADER]: settings.apiKey,
    [LLM_PROVIDER_HEADER]: settings.provider,
  }
}

/** 只露出头尾，用于界面上展示「已保存哪把钥匙」 */
export function maskKey(apiKey: string): string {
  if (apiKey.length <= 10) {
    return '••••••'
  }
  return `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}`
}