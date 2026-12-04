import type { LlmProviderId } from './llm.providers.js';

export type LlmRole = 'system' | 'user' | 'assistant';

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmChatOptions {
  temperature?: number;
  maxTokens?: number;
  /** 外部取消信号；客户端断开时用它中止上游请求，避免白跑一次生成 */
  signal?: AbortSignal;
}

/**
 * 访客自带的一组凭据，来自浏览器设置。
 * 只在本次请求内使用，不落库、不写日志。
 */
export interface LlmCredentials {
  provider: LlmProviderId;
  apiKey: string;
}

/** 设置面板里「测试连接」的返回，用来告诉用户实际在跑哪个模型 */
export interface LlmVerifyResult {
  provider: LlmProviderId;
  providerLabel: string;
  model: string;
  latencyMs: number;
}

/** 配置接口里对外的厂商信息，不含地址等实现细节 */
export interface LlmPublicProvider {
  id: LlmProviderId;
  label: string;
  note: string;
  keyUrl: string;
  keyPrefix: string;
  model: string;
}

/** GET /api/llm/config 的返回：前端据此渲染设置面板与首屏引导 */
export interface LlmConfigResponse {
  /** 服务端是否已配置密钥；false 时访客必须自带 */
  serverKeyConfigured: boolean;
  defaultProvider: LlmProviderId;
  providers: LlmPublicProvider[];
}

/**
 * 大模型调用抽象。
 * 业务层只依赖这个接口，换厂商（通义、Kimi、OpenAI…）时新增实现即可。
 */
export interface LlmProvider {
  /** 服务端自己有没有配置密钥（有的话访客可以不填） */
  readonly serverKeyConfigured: boolean;
  /** 服务端默认厂商，设置面板的预选项 */
  readonly defaultProvider: LlmProviderId;
  /** 返回模型生成的纯文本；带 credentials 时用访客的密钥与厂商 */
  chat(
    messages: LlmMessage[],
    options?: LlmChatOptions,
    credentials?: LlmCredentials,
  ): Promise<string>;
  /**
   * 流式返回增量文本，逐段 yield。
   * 调用方拿到的拼接结果应当与 chat() 一致；中途断开就停止 yield。
   */
  chatStream(
    messages: LlmMessage[],
    options?: LlmChatOptions,
    credentials?: LlmCredentials,
  ): AsyncGenerator<string>;
  /** 试调一次极短的请求，确认密钥可用 */
  verify(credentials: LlmCredentials): Promise<LlmVerifyResult>;
}