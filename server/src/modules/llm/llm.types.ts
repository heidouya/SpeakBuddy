import type { LlmProviderId } from './llm.providers.js';

export type LlmRole = 'system' | 'user' | 'assistant' | 'tool';

/**
 * 一次工具调用。参数是模型给的 JSON 字符串，原样保留：
 * 解析失败要作为「工具报错」回填给模型，而不是让整次对话失败。
 */
export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface LlmMessage {
  role: LlmRole;
  content: string;
  /** assistant 发起工具调用时带上，和下一轮的 tool 消息按 id 对上 */
  toolCalls?: LlmToolCall[];
  /** role=tool 时指出这是在回应哪一次调用 */
  toolCallId?: string;
}

/** 直接使用 OpenAI 兼容协议的工具声明格式，换厂商时不用再翻译一次 */
export interface LlmToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LlmChatOptions {
  temperature?: number;
  maxTokens?: number;
  /** 外部取消信号；客户端断开时用它中止上游请求，避免白跑一次生成 */
  signal?: AbortSignal;
  /** 本轮允许模型调用的工具；空数组或不传表示纯文本对话 */
  tools?: LlmToolDefinition[];
}

/**
 * 流式一次调用的产出：要么是增量文本，要么是这一轮想调用的工具。
 * 两者不会在同一次 yield 里混着出现，调用方按 type 分支就行。
 */
export type LlmStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool-calls'; calls: LlmToolCall[] };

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
   * 流式返回一次调用的产出：增量文本，或这一轮要调用的工具。
   * 调用方拿到的文本拼接结果应当与 chat() 一致；中途断开就停止 yield。
   */
  streamTurn(
    messages: LlmMessage[],
    options?: LlmChatOptions,
    credentials?: LlmCredentials,
  ): AsyncGenerator<LlmStreamEvent>;
  /**
   * 只要文本的流式版本，内部就是过滤掉 tool-calls 的 streamTurn。
   * 翻译、评测这类不需要工具的调用走这条更省心。
   */
  chatStream(
    messages: LlmMessage[],
    options?: LlmChatOptions,
    credentials?: LlmCredentials,
  ): AsyncGenerator<string>;
  /** 试调一次极短的请求，确认密钥可用 */
  verify(credentials: LlmCredentials): Promise<LlmVerifyResult>;
}