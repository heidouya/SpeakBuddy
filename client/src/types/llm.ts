/** 与后端 llm.providers.ts 的白名单保持一致 */
export type LlmProviderId = 'deepseek' | 'moonshot' | 'dashscope' | 'zhipu' | 'openai'

/** 设置面板里展示的厂商信息，来自 GET /api/llm/config */
export interface LlmProviderOption {
  id: LlmProviderId
  label: string
  note: string
  keyUrl: string
  keyPrefix: string
  model: string
}

export interface LlmConfigResponse {
  /** 站点自己有没有配密钥；有的话访客可以不填 */
  serverKeyConfigured: boolean
  defaultProvider: LlmProviderId
  providers: LlmProviderOption[]
}

/** 存在浏览器里的凭据，请求时放进 X-LLM-Key / X-LLM-Provider */
export interface LlmKeySettings {
  provider: LlmProviderId
  apiKey: string
}

export interface VerifyKeyResponse {
  provider: LlmProviderId
  providerLabel: string
  model: string
  latencyMs: number
}