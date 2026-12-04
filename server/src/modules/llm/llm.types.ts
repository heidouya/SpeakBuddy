export type LlmRole = 'system' | 'user' | 'assistant'

export interface LlmMessage {
  role: LlmRole
  content: string
}

export interface LlmChatOptions {
  temperature?: number
  maxTokens?: number
}

/**
 * 大模型调用抽象。
 * 业务层只依赖这个接口，换厂商（通义、Kimi、OpenAI…）时新增实现即可。
 */
export interface LlmProvider {
  /** 服务是否已配置可用（缺 key 时为 false） */
  readonly configured: boolean
  /** 返回模型生成的纯文本，失败时抛 HTTP 语义的异常 */
  chat(messages: LlmMessage[], options?: LlmChatOptions): Promise<string>
}