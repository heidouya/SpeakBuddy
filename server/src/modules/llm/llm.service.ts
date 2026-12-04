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
import {
  LlmBudget,
  isRetryableLlmError,
  llmErrorCode,
  parseRetryAfter,
  retryAfterMsOf,
  withRetryAfter,
} from './llm.retry.js';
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
/** 退避等待的上限，免得厂商给个夸张的 Retry-After 把用户按在那儿 */
const MAX_BACKOFF_MS = 3000;

/**
 * OpenAI 兼容协议的通用实现。
 *
 * 两种密钥来源：
 * 1. 访客在设置面板里自带（请求头 X-LLM-Key + X-LLM-Provider），只作用于当次请求；
 * 2. 服务端 .env 里的 LLM_API_KEY，作为作者自用或兜底。
 *
 * 访客密钥不落库、不进日志、不回传前端；日志里只有状态码与截断后的响应体。
 *
 * 超时分三层，别混成一个数：
 * - 单次尝试（LLM_ATTEMPT_MS）：流式下只管到第一个字，非流式管整次生成；
 * - 总预算（LLM_BUDGET_MS）：跨多次重试共享，扣完就不再试，用户的等待有上限；
 * - 流式整段（LLM_STREAM_MAX_MS）：首字之后的总上限，只防跑飞，不影响正常长回复。
 */
@Injectable()
export class LlmService implements LlmProvider {
  private readonly logger = new Logger(LlmService.name);
  private readonly serverApiKey: string;
  private readonly serverProvider: LlmProviderId;
  private readonly serverBaseUrl: string;
  private readonly serverModel: string;
  private readonly budgetMs: number;
  private readonly attemptMs: number;
  private readonly streamMaxMs: number;
  private readonly maxAttempts: number;
  private readonly backoffMs: number;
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

    this.budgetMs = this.positiveNumber(config.get<string>('LLM_BUDGET_MS'), 22000);
    this.attemptMs = this.positiveNumber(config.get<string>('LLM_ATTEMPT_MS'), 10000);
    this.streamMaxMs = this.positiveNumber(config.get<string>('LLM_STREAM_MAX_MS'), 90000);
    this.maxAttempts = Math.max(1, this.positiveNumber(config.get<string>('LLM_MAX_ATTEMPTS'), 2));
    this.backoffMs = this.nonNegativeNumber(config.get<string>('LLM_RETRY_BACKOFF_MS'), 350);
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

    const data = await this.withRetry('对话', (budget) =>
      this.completeOnce(
        config,
        {
          model: config.model,
          messages,
          temperature: options.temperature ?? this.temperature,
          max_tokens: options.maxTokens ?? this.maxTokens,
          stream: false,
        },
        budget,
      ),
    );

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
   *
   * 重试只能发生在「还没吐过一个字」之前：一旦开口，换一次尝试就会出现两个开头。
   */
  async *chatStream(
    messages: LlmMessage[],
    options: LlmChatOptions = {},
    credentials?: LlmCredentials,
  ): AsyncGenerator<string> {
    const config = this.pickConfig(credentials);
    const body = {
      model: config.model,
      messages,
      temperature: options.temperature ?? this.temperature,
      max_tokens: options.maxTokens ?? this.maxTokens,
      stream: true,
    };

    const budget = new LlmBudget(this.budgetMs);

    for (let attempt = 1; ; attempt += 1) {
      let emitted = false;

      try {
        for await (const chunk of this.streamOnce(config, body, budget, options.signal)) {
          emitted = true;
          yield chunk;
        }
        return;
      } catch (error) {
        // 已经输出过内容就不再重来，否则用户会看到、听到两个开头
        const wait = emitted ? null : this.retryDelayAfter(error, attempt, budget);
        if (wait === null) {
          throw error;
        }
        this.logger.warn(
          `流式对话第 ${attempt} 次尝试失败（${llmErrorCode(error)}），${wait}ms 后重试`,
        );
        await this.sleep(wait);
      }
    }
  }

  /** 用一条极短的请求验证密钥，失败会抛出带 code 的异常由前端展示。
   * 验证不重试：密钥错了重试一百次也是错的，还要用户多等一轮。 */
  async verify(credentials: LlmCredentials): Promise<LlmVerifyResult> {
    const config = this.pickConfig(credentials);
    const startedAt = Date.now();

    await this.completeOnce(
      config,
      {
        model: config.model,
        messages: [{ role: 'user', content: 'ping' }],
        temperature: 0,
        max_tokens: 4,
        stream: false,
      },
      new LlmBudget(Math.min(this.attemptMs, this.budgetMs)),
    );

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

  /** 非流式的一次尝试：预算全给它，慢回复不该被单次上限切掉 */
  private async completeOnce(
    config: ResolvedConfig,
    body: Record<string, unknown>,
    budget: LlmBudget,
  ): Promise<ChatCompletionResponse> {
    const timeoutMs = budget.remainingMs;
    if (timeoutMs <= 0) {
      throw this.timeoutError();
    }

    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw this.mapFetchError(error, config, false);
    }

    if (!response.ok) {
      throw await this.httpError(response, config);
    }

    return (await response.json()) as ChatCompletionResponse;
  }

  /** 流式的一次尝试：首字之前受单次上限约束，首字之后只受整段上限约束 */
  private async *streamOnce(
    config: ResolvedConfig,
    body: Record<string, unknown>,
    budget: LlmBudget,
    external?: AbortSignal,
  ): AsyncGenerator<string> {
    const firstTokenMs = Math.min(this.attemptMs, budget.remainingMs);
    if (firstTokenMs <= 0) {
      throw this.timeoutError();
    }

    // 首字与整段是两个不同的上限，用 `AbortSignal.any` 换不掉已经挂上的计时器，
    // 所以自己控一个 controller：拿到第一个字时把定时器改长
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;

    const arm = (ms: number): void => {
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, ms);
    };

    const onExternalAbort = (): void => controller.abort();
    external?.addEventListener('abort', onExternalAbort, { once: true });

    const release = (): void => {
      if (timer) {
        clearTimeout(timer);
      }
      external?.removeEventListener('abort', onExternalAbort);
    };

    arm(firstTokenMs);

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
        signal: controller.signal,
      });
    } catch (error) {
      release();
      throw this.mapFetchError(error, config, timedOut, external);
    }

    if (!response.ok) {
      release();
      throw await this.httpError(response, config);
    }

    const streamBody = response.body;
    if (!streamBody) {
      release();
      throw new BadGatewayException({
        message: '大模型没有返回内容，请再试一次',
        code: 'llm_empty_reply',
      });
    }

    const reader = streamBody.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let started = false;

    try {
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (error) {
          throw this.mapFetchError(error, config, timedOut, external);
        }

        if (chunk.done) {
          return;
        }

        if (!started) {
          started = true;
          arm(this.streamMaxMs);
        }

        buffer += decoder.decode(chunk.value, { stream: true });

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
      release();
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

  /** 带重试地跑一次非流式调用；重试次数、退避、预算都在这里统一管 */
  private async withRetry<T>(
    label: string,
    run: (budget: LlmBudget) => Promise<T>,
  ): Promise<T> {
    const budget = new LlmBudget(this.budgetMs);

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await run(budget);
      } catch (error) {
        const wait = this.retryDelayAfter(error, attempt, budget);
        if (wait === null) {
          throw error;
        }
        this.logger.warn(
          `${label}第 ${attempt} 次尝试失败（${llmErrorCode(error)}），${wait}ms 后重试`,
        );
        await this.sleep(wait);
      }
    }
  }

  /**
   * 这次失败还值不值得再试：看错误类型、剩余次数、剩余预算。
   * 返回 null 表示别再试了，把原始错误抛出去。
   */
  private retryDelayAfter(error: unknown, attempt: number, budget: LlmBudget): number | null {
    if (!isRetryableLlmError(error) || attempt >= this.maxAttempts) {
      return null;
    }

    const suggested = retryAfterMsOf(error);
    const wait = Math.min(suggested ?? this.backoffMs * attempt, MAX_BACKOFF_MS);

    // 等完了还得留出起码一秒给下一次尝试，否则重试只是让用户多等一下同一个错误
    if (budget.remainingMs <= wait + 1000) {
      return null;
    }
    return wait;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private mapFetchError(
    error: unknown,
    config: ResolvedConfig,
    timedOut: boolean,
    external?: AbortSignal,
  ): Error {
    // 客户端自己断开（用户刷新页面、点了停止）就别翻译成超时，原样往上传
    if (external?.aborted) {
      return error instanceof Error ? error : new Error('aborted');
    }

    if (
      timedOut ||
      (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
    ) {
      return this.timeoutError();
    }

    this.logger.error(
      `请求大模型失败（${config.provider}）：${error instanceof Error ? error.message : String(error)}`,
    );
    return new BadGatewayException({
      message: '连不上模型厂商，请检查本机网络后再试',
      code: 'llm_unreachable',
    });
  }

  private timeoutError(): RequestTimeoutException {
    return new RequestTimeoutException({
      message: '大模型响应超时，请再试一次',
      code: 'llm_timeout',
    });
  }

  /** 非 2xx：记一条日志，翻成前端能区分处理的异常（429 带上厂商建议的等待时间） */
  private async httpError(response: Response, config: ResolvedConfig): Promise<Error> {
    // 只记录状态码与截断后的响应体，绝不打印请求头，避免密钥进日志
    const detail = await response.text().catch(() => '');
    this.logger.error(
      `大模型返回 ${response.status}（${config.provider}，${config.source === 'request' ? '访客密钥' : '服务端密钥'}）：${detail.slice(0, 300)}`,
    );

    const error = this.mapHttpError(response.status, config.source);
    const retryAfter = parseRetryAfter(response.headers?.get?.('retry-after'));
    return retryAfter === undefined ? error : withRetryAfter(error, retryAfter);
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

  private positiveNumber(raw: string | undefined, fallback: number): number {
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  /** 退避等待允许 0：测试里要把等待压掉，否则每个用例白等几百毫秒 */
  private nonNegativeNumber(raw: string | undefined, fallback: number): number {
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  }
}