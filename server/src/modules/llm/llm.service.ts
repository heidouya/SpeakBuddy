import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  RequestTimeoutException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_PROVIDER_ID,
  LLM_PROVIDERS,
  isLlmProviderId,
  type LlmProviderId,
} from './llm.providers.js';
import type {
  LlmChatOptions,
  LlmCredentials,
  LlmMessage,
  LlmProvider,
  LlmVerifyResult,
} from './llm.types.js';

/** OpenAI 兼容协议的响应结构，只取用得到的字段 */
interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

/** 一次调用实际使用的配置，来源是访客密钥或服务端 .env */
interface ResolvedConfig {
  provider: LlmProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  source: 'request' | 'server';
}

const MAX_KEY_LENGTH = 200;
/** 访客密钥理论上可以很短，但太短基本是复制漏了 */
const MIN_KEY_LENGTH = 8;

/**
 * OpenAI 兼容协议的通用实现。
 *
 * 两种密钥来源：
 * 1. 访客在设置面板里自带（请求头 X-LLM-Key + X-LLM-Provider），只作用于当次请求；
 * 2. 服务端 .env 里的 LLM_API_KEY，作为作者自用或兜底。
 *
 * 访客密钥不落库、不进日志、不回传前端；日志里只有状态码与截断后的响应体。
 */
@Injectable()
export class LlmService implements LlmProvider {
  private readonly logger = new Logger(LlmService.name);
  private readonly serverApiKey: string;
  private readonly serverProvider: LlmProviderId;
  private readonly serverBaseUrl: string;
  private readonly serverModel: string;
  private readonly timeoutMs: number;
  private readonly temperature: number;
  private readonly maxTokens: number;

  constructor(config: ConfigService) {
    this.serverApiKey = config.get<string>('LLM_API_KEY')?.trim() ?? '';

    const rawProvider = (config.get<string>('LLM_PROVIDER')?.trim() ?? '').toLowerCase();
    this.serverProvider = isLlmProviderId(rawProvider) ? rawProvider : DEFAULT_PROVIDER_ID;

    const preset = LLM_PROVIDERS[this.serverProvider];
    this.serverBaseUrl = (config.get<string>('LLM_BASE_URL')?.trim() || preset.baseUrl).replace(
      /\/+$/,
      '',
    );
    this.serverModel = config.get<string>('LLM_MODEL')?.trim() || preset.model;

    this.timeoutMs = Number(config.get<string>('LLM_TIMEOUT_MS') ?? 30000);
    this.temperature = Number(config.get<string>('LLM_TEMPERATURE') ?? 0.7);
    this.maxTokens = Number(config.get<string>('LLM_MAX_TOKENS') ?? 300);

    if (!this.serverApiKey) {
      this.logger.log('未配置服务端 LLM_API_KEY，访客需要在设置面板里填自己的密钥');
    }
  }

  get serverKeyConfigured(): boolean {
    return this.serverApiKey.length > 0;
  }

  get defaultProvider(): LlmProviderId {
    return this.serverProvider;
  }

  async chat(
    messages: LlmMessage[],
    options: LlmChatOptions = {},
    credentials?: LlmCredentials,
  ): Promise<string> {
    const config = this.pickConfig(credentials);

    const data = await this.postCompletion(config, {
      model: config.model,
      messages,
      temperature: options.temperature ?? this.temperature,
      max_tokens: options.maxTokens ?? this.maxTokens,
      stream: false,
    });

    const content = data.choices?.[0]?.message?.content?.trim();

    if (!content) {
      throw new BadGatewayException({
        message: '大模型没有返回内容，请再试一次',
        code: 'llm_empty_reply',
      });
    }
    return content;
  }

  /**
   * 流式对话：按 OpenAI 兼容协议的 SSE 逐块读，只取 delta.content。
   *
   * 上游用 `stream: true`，响应体是 `data: {...}\n\n` 的行序列，最后一行 `data: [DONE]`。
   * 这里按行缓冲而不是按块解析：一个 chunk 可能截断在 JSON 中间，
   * 只有攒到换行才说明这一行完整。
   */
  async *chatStream(
    messages: LlmMessage[],
    options: LlmChatOptions = {},
    credentials?: LlmCredentials,
  ): AsyncGenerator<string> {
    const config = this.pickConfig(credentials);
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout;

    const response = await this.openStream(
      config,
      {
        model: config.model,
        messages,
        temperature: options.temperature ?? this.temperature,
        max_tokens: options.maxTokens ?? this.maxTokens,
        stream: true,
      },
      signal,
    );

    const body = response.body;
    if (!body) {
      throw new BadGatewayException({
        message: '大模型没有返回内容，请再试一次',
        code: 'llm_empty_reply',
      });
    }

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          return;
        }

        buffer += decoder.decode(value, { stream: true });

        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf('\n');

          if (!line.startsWith('data:')) {
            continue;
          }

          const payload = line.slice('data:'.length).trim();
          if (payload === '[DONE]') {
            return;
          }

          const delta = this.readDelta(payload);
          if (delta) {
            yield delta;
          }
        }
      }
    } finally {
      // 调用方提前 break 或不看了，要把上游连接关掉，别让它继续生成
      await reader.cancel().catch(() => undefined);
    }
  }

  /** 从一行 SSE data 里取增量文本；心跳、usage 尾块、坏行都返回空串 */
  private readDelta(payload: string): string {
    try {
      const chunk = JSON.parse(payload) as {
        choices?: Array<{ delta?: { content?: string | null } }>;
      };
      const content = chunk.choices?.[0]?.delta?.content;
      return typeof content === 'string' ? content : '';
    } catch {
      // 厂商偶尔会插注释行或半截 JSON，跳过即可，不影响后续解析
      return '';
    }
  }

  /** 发起流式请求，共用非流式那套错误映射 */
  private async openStream(
    config: ResolvedConfig,
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new RequestTimeoutException({
          message: '大模型响应超时，请再试一次',
          code: 'llm_timeout',
        });
      }
      this.logger.error(
        `请求大模型失败（${config.provider}）：${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadGatewayException({
        message: '连不上模型厂商，请检查本机网络后再试',
        code: 'llm_unreachable',
      });
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(
        `大模型返回 ${response.status}（${config.provider}，${config.source === 'request' ? '访客密钥' : '服务端密钥'}）：${detail.slice(0, 300)}`,
      );
      throw this.mapHttpError(response.status, config.source);
    }

    return response;
  }

  /** 用一条极短的请求验证密钥，失败会抛出带 code 的异常由前端展示 */
  async verify(credentials: LlmCredentials): Promise<LlmVerifyResult> {
    const config = this.pickConfig(credentials);
    const startedAt = Date.now();

    await this.postCompletion(config, {
      model: config.model,
      messages: [{ role: 'user', content: 'ping' }],
      temperature: 0,
      max_tokens: 4,
      stream: false,
    });

    return {
      provider: config.provider,
      providerLabel: LLM_PROVIDERS[config.provider].label,
      model: config.model,
      latencyMs: Date.now() - startedAt,
    };
  }

  /** 决定这次调用用谁的配置：访客密钥优先，其次服务端，都没有就提示去设置 */
  private pickConfig(credentials?: LlmCredentials): ResolvedConfig {
    if (credentials?.apiKey) {
      const apiKey = credentials.apiKey.trim();

      if (apiKey.length < MIN_KEY_LENGTH || apiKey.length > MAX_KEY_LENGTH) {
        throw new BadRequestException({
          message: '密钥格式不对，请重新复制一次',
          code: 'llm_key_malformed',
        });
      }

      const preset = LLM_PROVIDERS[credentials.provider];
      if (!preset) {
        throw new BadRequestException({
          message: '不支持的模型厂商，请刷新页面后重试',
          code: 'llm_provider_invalid',
        });
      }

      return {
        provider: preset.id,
        apiKey,
        baseUrl: preset.baseUrl,
        model: preset.model,
        source: 'request',
      };
    }

    if (this.serverApiKey) {
      return {
        provider: this.serverProvider,
        apiKey: this.serverApiKey,
        baseUrl: this.serverBaseUrl,
        model: this.serverModel,
        source: 'server',
      };
    }

    throw new UnauthorizedException({
      message: '还没有填写大模型密钥，填写后就能开始练习',
      code: 'llm_key_missing',
    });
  }

  private async postCompletion(
    config: ResolvedConfig,
    body: Record<string, unknown>,
  ): Promise<ChatCompletionResponse> {
    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new RequestTimeoutException({
          message: '大模型响应超时，请再试一次',
          code: 'llm_timeout',
        });
      }
      this.logger.error(
        `请求大模型失败（${config.provider}）：${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadGatewayException({
        message: '连不上模型厂商，请检查本机网络后再试',
        code: 'llm_unreachable',
      });
    }

    if (!response.ok) {
      // 只记录状态码与截断后的响应体，绝不打印请求头，避免密钥进日志
      const detail = await response.text().catch(() => '');
      this.logger.error(
        `大模型返回 ${response.status}（${config.provider}，${config.source === 'request' ? '访客密钥' : '服务端密钥'}）：${detail.slice(0, 300)}`,
      );
      throw this.mapHttpError(response.status, config.source);
    }

    return (await response.json()) as ChatCompletionResponse;
  }

  /** 把厂商的 HTTP 状态翻译成前端能区分处理的 code */
  private mapHttpError(status: number, source: ResolvedConfig['source']): Error {
    if (status === 401 || status === 403) {
      return source === 'request'
        ? new UnauthorizedException({
            message: '密钥无效或已过期，请重新填写',
            code: 'llm_key_invalid',
          })
        : new BadGatewayException({
            message: '站点配置的密钥鉴权失败，请联系维护者',
            code: 'llm_server_key_invalid',
          });
    }

    if (status === 402) {
      return new BadGatewayException({
        message: '账户余额不足，请到厂商控制台充值后再试',
        code: 'llm_insufficient_balance',
      });
    }

    if (status === 429) {
      return new ServiceUnavailableException({
        message: '请求太频繁了，稍等一下再试',
        code: 'llm_rate_limited',
      });
    }

    if (status === 400 || status === 422) {
      return new BadGatewayException({
        message: '请求被模型拒绝了，可能是材料太长，换个短点的材料试试',
        code: 'llm_bad_request',
      });
    }

    return new BadGatewayException({
      message: '大模型服务暂时不可用，请稍后再试',
      code: 'llm_unavailable',
    });
  }
}