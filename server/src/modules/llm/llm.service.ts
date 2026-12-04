import {
  BadGatewayException,
  Injectable,
  Logger,
  RequestTimeoutException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LlmChatOptions, LlmMessage, LlmProvider } from './llm.types.js';

/** OpenAI 兼容协议的响应结构，只取用得到的字段 */
interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const DEFAULT_MODEL = 'deepseek-chat';

/**
 * OpenAI 兼容协议的通用实现。
 *
 * DeepSeek、通义、Kimi、OpenAI 都支持 /chat/completions 这套格式，
 * 换厂商只需要改 .env 里的 LLM_BASE_URL 和 LLM_MODEL，代码不动。
 * 密钥只存在于后端进程环境变量里，永远不会返回给前端。
 */
@Injectable()
export class LlmService implements LlmProvider {
  private readonly logger = new Logger(LlmService.name);
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly temperature: number;
  private readonly maxTokens: number;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('LLM_API_KEY')?.trim() ?? '';
    this.baseUrl = (config.get<string>('LLM_BASE_URL')?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.model = config.get<string>('LLM_MODEL')?.trim() || DEFAULT_MODEL;
    this.timeoutMs = Number(config.get<string>('LLM_TIMEOUT_MS') ?? 30000);
    this.temperature = Number(config.get<string>('LLM_TEMPERATURE') ?? 0.7);
    this.maxTokens = Number(config.get<string>('LLM_MAX_TOKENS') ?? 300);

    if (!this.apiKey) {
      this.logger.warn('未配置 LLM_API_KEY，对话接口将返回 503，请参考 .env.example 填写');
    }
  }

  get configured(): boolean {
    return this.apiKey.length > 0;
  }

  async chat(messages: LlmMessage[], options: LlmChatOptions = {}): Promise<string> {
    if (!this.configured) {
      throw new ServiceUnavailableException('服务端还没有配置大模型密钥，请联系管理员');
    }

    const body = {
      model: this.model,
      messages,
      temperature: options.temperature ?? this.temperature,
      max_tokens: options.maxTokens ?? this.maxTokens,
      stream: false,
    };

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new RequestTimeoutException('大模型响应超时，请再试一次');
      }
      this.logger.error(`请求大模型失败：${error instanceof Error ? error.message : String(error)}`);
      throw new BadGatewayException('无法连接大模型服务，请检查网络或 Base URL');
    }

    if (!response.ok) {
      // 只记录状态码与截断后的响应体，绝不打印请求头，避免密钥进日志
      const detail = await response.text().catch(() => '');
      this.logger.error(`大模型返回 ${response.status}：${detail.slice(0, 300)}`);

      if (response.status === 401 || response.status === 403) {
        throw new BadGatewayException('大模型鉴权失败，请检查服务端 LLM_API_KEY 配置');
      }
      if (response.status === 429) {
        throw new ServiceUnavailableException('请求太频繁了，稍等一下再试');
      }
      throw new BadGatewayException('大模型服务暂时不可用，请稍后再试');
    }

    const data = (await response.json()) as ChatCompletionResponse;
    const content = data.choices?.[0]?.message?.content?.trim();

    if (!content) {
      throw new BadGatewayException('大模型没有返回内容，请再试一次');
    }
    return content;
  }
}