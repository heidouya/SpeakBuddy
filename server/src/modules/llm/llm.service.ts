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
import { MetricsService } from '../metrics/metrics.service.js';
import type { LlmCallKind, LlmCallTrace } from '../metrics/metrics.types.js';
import {
  DEFAULT_PROVIDER_ID,
  LLM_PROVIDERS,
  isLlmProviderId,
  type LlmProviderId,
} from './llm.providers.js';
import {
  LlmBudget,
  isFallbackableLlmError,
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
  LlmStreamEvent,
  LlmToolCall,
  LlmVerifyResult,
} from './llm.types.js';

/** OpenAI 兼容协议的响应结构，只取用得到的字段 */
interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
}

/** 流式一块 delta 里我们关心的部分：文本与工具调用的增量 */
interface ParsedChunk {
  text: string;
  toolCalls?: Array<{
    index?: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }>;
}

/**
 * 把内部消息翻译成 OpenAI 协议的形状。
 * 纯文本消息就是 { role, content }；带工具的消息要多带几个字段，
 * 不在这里翻译的话，agent 循环的第二轮会被厂商当成普通对话。
 */
function serializeMessages(messages: LlmMessage[]): unknown[] {
  return messages.map((message) => {
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant',
        // 只调工具、没有说话时 content 必须是 null，空串会被某些厂商当成空回复
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        })),
      };
    }

    if (message.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: message.toolCallId,
        content: message.content,
      };
    }

    return { role: message.role, content: message.content };
  });
}

/** 非流式响应里的 tool_calls 翻成内部结构，缺 id 的补一个，免得回填时对不上 */
function readToolCalls(data: ChatCompletionResponse): LlmToolCall[] {
  const raw = data.choices?.[0]?.message?.tool_calls ?? [];
  return raw.map((call, index) => ({
    id: call.id ?? `call_${index}`,
    name: call.function?.name ?? '',
    arguments: call.function?.arguments ?? '{}',
  }));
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
  /** 服务端可用的候选链：主厂商在前，回退按 `.env` 里的顺序；访客密钥永远只有一家 */
  private readonly serverCandidates: ResolvedConfig[];
  private readonly budgetMs: number;
  private readonly attemptMs: number;
  private readonly streamMaxMs: number;
  private readonly maxAttempts: number;
  private readonly backoffMs: number;
  private readonly temperature: number;
  private readonly maxTokens: number;

  constructor(
    config: ConfigService,
    private readonly metrics: MetricsService,
  ) {
    this.serverApiKey = config.get<string>('LLM_API_KEY')?.trim() ?? '';

    const rawProvider = (config.get<string>('LLM_PROVIDER')?.trim() ?? '').toLowerCase();
    this.serverProvider = isLlmProviderId(rawProvider) ? rawProvider : DEFAULT_PROVIDER_ID;

    const preset = LLM_PROVIDERS[this.serverProvider];
    this.serverBaseUrl = (config.get<string>('LLM_BASE_URL')?.trim() || preset.baseUrl).replace(
      /\/+$/,
      '',
    );
    this.serverModel = config.get<string>('LLM_MODEL')?.trim() || preset.model;
    this.serverCandidates = this.buildServerCandidates(config);

    this.budgetMs = this.positiveNumber(config.get<string>('LLM_BUDGET_MS'), 22000);
    this.attemptMs = this.positiveNumber(config.get<string>('LLM_ATTEMPT_MS'), 10000);
    this.streamMaxMs = this.positiveNumber(config.get<string>('LLM_STREAM_MAX_MS'), 90000);
    this.maxAttempts = Math.max(1, this.positiveNumber(config.get<string>('LLM_MAX_ATTEMPTS'), 2));
    this.backoffMs = this.nonNegativeNumber(config.get<string>('LLM_RETRY_BACKOFF_MS'), 350);
    this.temperature = Number(config.get<string>('LLM_TEMPERATURE') ?? 0.7);
    this.maxTokens = Number(config.get<string>('LLM_MAX_TOKENS') ?? 300);

    if (this.serverCandidates.length === 0) {
      this.logger.log('未配置服务端 LLM_API_KEY，访客需要在设置面板里填自己的密钥');
    }
  }

  get serverKeyConfigured(): boolean {
    return this.serverCandidates.length > 0;
  }

  get defaultProvider(): LlmProviderId {
    return this.serverProvider;
  }

  async chat(
    messages: LlmMessage[],
    options: LlmChatOptions = {},
    credentials?: LlmCredentials,
  ): Promise<string> {
    const configs = this.pickConfigs(credentials);
    const startedAt = Date.now();
    const trace = this.newTrace('chat');

    try {
      const data = await this.runWithChain('对话', configs, (config, budget) => {
        trace.providers.push(config.provider);
        return this.completeOnce(
          config,
          {
            model: config.model,
            messages: serializeMessages(messages),
            temperature: options.temperature ?? this.temperature,
            max_tokens: options.maxTokens ?? this.maxTokens,
            stream: false,
            ...(options.tools?.length ? { tools: options.tools, tool_choice: 'auto' } : {}),
          },
          budget,
        );
      });

      const content = data.choices?.[0]?.message?.content?.trim();

      if (!content) {
        throw new BadGatewayException({
          message: '大模型没有返回内容，请再试一次',
          code: 'llm_empty_reply',
        });
      }

      trace.outcome = 'ok';
      trace.chars = content.length;
      return content;
    } catch (error) {
      trace.outcome = 'error';
      trace.code = llmErrorCode(error);
      throw error;
    } finally {
      this.finishTrace(trace, startedAt);
    }
  }

  /** 只要文本的流式版本；翻译、评测这类不需要工具的调用走这条 */
  async *chatStream(
    messages: LlmMessage[],
    options: LlmChatOptions = {},
    credentials?: LlmCredentials,
  ): AsyncGenerator<string> {
    for await (const event of this.streamTurn(messages, options, credentials)) {
      if (event.type === 'delta') {
        yield event.text;
      }
    }
  }

  /**
   * 流式一轮调用：按 OpenAI 兼容协议的 SSE 逐块读，取 delta.content 与 delta.tool_calls。
   *
   * 上游用 `stream: true`，响应体是 `data: {...}\n\n` 的行序列，最后一行 `data: [DONE]`。
   * 这里按行缓冲而不是按块解析：一个 chunk 可能截断在 JSON 中间，
   * 只有攒到换行才说明这一行完整。
   *
   * 工具调用在流式下是分片给的：先来 id 和函数名，参数按 `{"word":` 这样的碎片
   * 一块块拼。所以按 index 攒进一张表，等整条流结束再一次性交出去——半截参数没法执行。
   *
   * 重试只能发生在「还没吐过一个字」之前：一旦开口，换一次尝试就会出现两个开头。
   */
  async *streamTurn(
    messages: LlmMessage[],
    options: LlmChatOptions = {},
    credentials?: LlmCredentials,
  ): AsyncGenerator<LlmStreamEvent> {
    const configs = this.pickConfigs(credentials);
    const budget = new LlmBudget(this.budgetMs);
    const startedAt = Date.now();
    const trace = this.newTrace('stream');
    let lastError: unknown;

    try {
      for (let index = 0; index < configs.length; index += 1) {
        const config = configs[index];
        const body = {
          model: config.model,
          messages: serializeMessages(messages),
          temperature: options.temperature ?? this.temperature,
          max_tokens: options.maxTokens ?? this.maxTokens,
          stream: true,
          ...(options.tools?.length ? { tools: options.tools, tool_choice: 'auto' } : {}),
        };

        for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
          let emitted = false;
          trace.providers.push(config.provider);

          try {
            for await (const event of this.streamOnce(config, body, budget, options.signal)) {
              if (event.type === 'delta') {
                emitted = true;
                // 只记第一次吐字的时刻：这才是用户感知的「等多久才看到东西」
                trace.firstTokenMs ??= Date.now() - startedAt;
                trace.chars = (trace.chars ?? 0) + event.text.length;
              }
              yield event;
            }
            trace.outcome = 'ok';
            return;
          } catch (error) {
            lastError = error;

            // 已经输出过内容就不再重来、也不换厂商，否则用户会看到、听到两个开头
            const step = emitted
              ? ({ action: 'fail' } as const)
              : this.decideAfterFailure(error, attempt, budget, index + 1 < configs.length);

            if (step.action === 'fail') {
              throw error;
            }

            if (step.action === 'next') {
              this.logger.warn(
                `流式对话：${config.provider} 不可用（${llmErrorCode(error)}），改用 ${configs[index + 1].provider}`,
              );
              break;
            }

            this.logger.warn(
              `流式对话第 ${attempt} 次尝试失败（${llmErrorCode(error)}），${step.waitMs}ms 后重试`,
            );
            await this.sleep(step.waitMs);
          }
        }
      }

      throw lastError;
    } catch (error) {
      trace.outcome = 'error';
      trace.code = llmErrorCode(error);
      throw error;
    } finally {
      // 没走到 return 也没报错，说明调用方提前 break 了（客户端断开、页面刷新）
      this.finishTrace(trace, startedAt);
    }
  }

  /** 用一条极短的请求验证密钥，失败会抛出带 code 的异常由前端展示。
   * 验证不重试：密钥错了重试一百次也是错的，还要用户多等一轮。 */
  async verify(credentials: LlmCredentials): Promise<LlmVerifyResult> {
    const config = this.pickConfig(credentials);
    const startedAt = Date.now();
    const trace = this.newTrace('verify');
    trace.providers.push(config.provider);

    try {
      await this.completeOnce(
        config,
        {
          model: config.model,
          messages: serializeMessages([{ role: 'user', content: 'ping' }]),
          temperature: 0,
          max_tokens: 4,
          stream: false,
        },
        new LlmBudget(Math.min(this.attemptMs, this.budgetMs)),
      );

      trace.outcome = 'ok';
      return {
        provider: config.provider,
        providerLabel: LLM_PROVIDERS[config.provider].label,
        model: config.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (error) {
      trace.outcome = 'error';
      trace.code = llmErrorCode(error);
      throw error;
    } finally {
      this.finishTrace(trace, startedAt);
    }
  }

  /** 一条空流水；outcome 默认「被放弃」，正常走完的路径会把它改成 ok */
  private newTrace(kind: LlmCallKind): LlmCallTrace {
    return {
      at: 0,
      kind,
      outcome: 'aborted',
      providers: [],
      attempts: 0,
      fallback: false,
      totalMs: 0,
    };
  }

  /** 收尾：补齐派生字段、写进指标、打一行能 grep 的日志 */
  private finishTrace(trace: LlmCallTrace, startedAt: number): void {
    trace.at = Date.now();
    trace.totalMs = trace.at - startedAt;
    trace.attempts = trace.providers.length;
    trace.fallback = new Set(trace.providers).size > 1;

    this.metrics.record(trace);
    this.logger.log(
      [
        '模型调用',
        `kind=${trace.kind}`,
        `outcome=${trace.outcome}`,
        `providers=${trace.providers.join(',') || '-'}`,
        `attempts=${trace.attempts}`,
        `fallback=${trace.fallback}`,
        `firstTokenMs=${trace.firstTokenMs ?? '-'}`,
        `totalMs=${trace.totalMs}`,
        `chars=${trace.chars ?? '-'}`,
        trace.code ? `code=${trace.code}` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }

  /**
   * 服务端这串候选怎么来：
   * 主厂商用 `LLM_API_KEY`（地址、模型可被 `LLM_BASE_URL` / `LLM_MODEL` 覆盖），
   * 回退厂商按 `LLM_FALLBACK_PROVIDERS` 的顺序，密钥取 `LLM_API_KEY_<厂商大写>`，
   * 模型取 `LLM_MODEL_<厂商大写>`（不填就用预设）。
   *
   * 没配密钥的回退厂商直接跳过——半死不活的候选比没有候选更难查。
   */
  private buildServerCandidates(config: ConfigService): ResolvedConfig[] {
    const candidates: ResolvedConfig[] = [];

    if (this.serverApiKey) {
      candidates.push({
        provider: this.serverProvider,
        apiKey: this.serverApiKey,
        baseUrl: this.serverBaseUrl,
        model: this.serverModel,
        source: 'server',
      });
    }

    const raw = config.get<string>('LLM_FALLBACK_PROVIDERS') ?? '';
    const seen = new Set<LlmProviderId>([this.serverProvider]);

    for (const item of raw.split(',')) {
      const id = item.trim().toLowerCase();
      if (!isLlmProviderId(id) || seen.has(id)) {
        continue;
      }
      seen.add(id);

      const key = config.get<string>(`LLM_API_KEY_${id.toUpperCase()}`)?.trim() ?? '';
      if (!key) {
        this.logger.warn(`LLM_FALLBACK_PROVIDERS 里写了 ${id}，但没有配 LLM_API_KEY_${id.toUpperCase()}，跳过`);
        continue;
      }

      const preset = LLM_PROVIDERS[id];
      candidates.push({
        provider: id,
        apiKey: key,
        // 地址也允许覆盖：自建代理、厂商改了域名、本地联调都用得上
        baseUrl: (config.get<string>(`LLM_BASE_URL_${id.toUpperCase()}`)?.trim() || preset.baseUrl).replace(
          /\/+$/,
          '',
        ),
        model: config.get<string>(`LLM_MODEL_${id.toUpperCase()}`)?.trim() || preset.model,
        source: 'server',
      });
    }

    if (candidates.length > 1) {
      this.logger.log(
        `服务端密钥候选链：${candidates.map((item) => item.provider).join(' → ')}`,
      );
    }
    return candidates;
  }

  /** 这次调用可以按顺序试哪些配置：访客密钥只有他自己那一家，绝不横跨 */
  private pickConfigs(credentials?: LlmCredentials): ResolvedConfig[] {
    if (credentials?.apiKey) {
      return [this.visitorConfig(credentials)];
    }

    if (this.serverCandidates.length > 0) {
      return this.serverCandidates;
    }

    throw new UnauthorizedException({
      message: '还没有填写大模型密钥，填写后就能开始练习',
      code: 'llm_key_missing',
    });
  }

  /** 只要一家时（验证密钥）用它 */
  private pickConfig(credentials?: LlmCredentials): ResolvedConfig {
    return this.pickConfigs(credentials)[0];
  }

  private visitorConfig(credentials: LlmCredentials): ResolvedConfig {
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
  ): AsyncGenerator<LlmStreamEvent> {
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
    /** 按 index 攒工具调用：参数是碎片，拼完才能执行 */
    const pending = new Map<number, LlmToolCall>();

    try {
      readStream: for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (error) {
          throw this.mapFetchError(error, config, timedOut, external);
        }

        if (chunk.done) {
          break;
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
            break readStream;
          }

          const parsed = this.readChunk(payload);

          for (const partial of parsed.toolCalls ?? []) {
            this.mergeToolCall(pending, partial);
          }

          if (parsed.text) {
            yield { type: 'delta', text: parsed.text };
          }
        }
      }
    } finally {
      release();
      // 调用方提前 break 或不看了，要把上游连接关掉，别让它继续生成
      await reader.cancel().catch(() => undefined);
    }

    // 整条流结束后才交出去：半截 JSON 参数交给上层只会执行出乱子
    if (pending.size > 0) {
      const calls = [...pending.entries()]
        .sort(([left], [right]) => left - right)
        .map(([, call]) => call);
      yield { type: 'tool-calls', calls };
    }
  }

  /** 把一块工具调用增量并进按 index 攒的表里 */
  private mergeToolCall(
    pending: Map<number, LlmToolCall>,
    partial: NonNullable<ParsedChunk['toolCalls']>[number],
  ): void {
    const index = partial.index ?? 0;
    const current = pending.get(index) ?? { id: '', name: '', arguments: '' };

    if (partial.id) {
      current.id = partial.id;
    }
    if (partial.function?.name) {
      current.name = partial.function.name;
    }
    if (partial.function?.arguments) {
      current.arguments += partial.function.arguments;
    }

    if (!current.id) {
      current.id = `call_${index}`;
    }

    pending.set(index, current);
  }

  /** 从一行 SSE data 里取文本与工具调用增量；心跳、usage 尾块、坏行都返回空 */
  private readChunk(payload: string): ParsedChunk {
    try {
      const chunk = JSON.parse(payload) as {
        choices?: Array<{
          delta?: {
            content?: string | null;
            tool_calls?: ParsedChunk['toolCalls'];
          };
        }>;
      };
      const delta = chunk.choices?.[0]?.delta;
      const content = delta?.content;
      return {
        text: typeof content === 'string' ? content : '',
        toolCalls: delta?.tool_calls,
      };
    } catch {
      // 厂商偶尔会插注释行或半截 JSON，跳过即可，不影响后续解析
      return { text: '' };
    }
  }

  /** 按候选链跑一次非流式调用：同一家内部先重试，还不行就换下一家 */
  private async runWithChain<T>(
    label: string,
    configs: ResolvedConfig[],
    run: (config: ResolvedConfig, budget: LlmBudget) => Promise<T>,
  ): Promise<T> {
    const budget = new LlmBudget(this.budgetMs);
    let lastError: unknown;

    for (let index = 0; index < configs.length; index += 1) {
      const config = configs[index];

      for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
        try {
          return await run(config, budget);
        } catch (error) {
          lastError = error;
          const step = this.decideAfterFailure(
            error,
            attempt,
            budget,
            index + 1 < configs.length,
          );

          if (step.action === 'fail') {
            throw error;
          }

          if (step.action === 'next') {
            this.logger.warn(
              `${label}：${config.provider} 不可用（${llmErrorCode(error)}），改用 ${configs[index + 1].provider}`,
            );
            break;
          }

          this.logger.warn(
            `${label}第 ${attempt} 次尝试失败（${llmErrorCode(error)}），${step.waitMs}ms 后重试`,
          );
          await this.sleep(step.waitMs);
        }
      }
    }

    throw lastError;
  }

  /**
   * 这次失败之后干什么：同一家再试一次、换下一家、还是直接认输。
   *
   * 顺序是「先原地重试，再换家」——限流和抖动往往当场就好，
   * 而换厂商意味着换模型、换语气，能不动就不动。
   */
  private decideAfterFailure(
    error: unknown,
    attempt: number,
    budget: LlmBudget,
    hasNext: boolean,
  ): { action: 'retry'; waitMs: number } | { action: 'next'; waitMs: 0 } | { action: 'fail' } {
    if (isRetryableLlmError(error) && attempt < this.maxAttempts) {
      // 厂商给了建议等待时间就听它的，但封一个上限，别被按在那儿
      const suggested = retryAfterMsOf(error);
      const waitMs = Math.min(suggested ?? this.backoffMs * attempt, MAX_BACKOFF_MS);

      // 等完了还得留出起码一秒给下一次尝试，否则重试只是让用户多等一下同一个错误
      if (budget.remainingMs > waitMs + 1000) {
        return { action: 'retry', waitMs };
      }
    }

    if (hasNext && isFallbackableLlmError(error) && budget.remainingMs > 1000) {
      return { action: 'next', waitMs: 0 };
    }

    return { action: 'fail' };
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