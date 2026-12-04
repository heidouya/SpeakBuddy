import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** 和 schema.prisma 里 `vector(1024)` 对齐：换模型时要一起改，否则写库会报维度不匹配 */
export const DEFAULT_EMBEDDING_DIMENSIONS = 1024;

/**
 * 文本向量化。
 *
 * 只用 OpenAI 兼容的 `/embeddings` 协议，不绑定厂商：OpenAI、阿里百炼（text-embedding-v3）、
 * 硅基流动上的 bge-m3 都是这个形状，配三行环境变量就能换。
 *
 * 三条刻意的行为：
 * 1. 没配置就当没有——语义复习退化成「按最近保存」，而不是报错；
 * 2. 调用失败返回 null，不抛——生词本的写入不该因为一次 embedding 失败而丢掉；
 * 3. 维度对不上就丢掉——写进 `vector(1024)` 列会直接失败，不如在入口挡掉并说明。
 */
@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly dimensions: number;
  private readonly sendDimensions: boolean;
  private readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('EMBEDDING_BASE_URL') ?? '').trim().replace(/\/+$/, '');
    this.apiKey = (config.get<string>('EMBEDDING_API_KEY') ?? '').trim();
    this.model = (config.get<string>('EMBEDDING_MODEL') ?? '').trim();
    this.dimensions = Number(config.get<string>('EMBEDDING_DIMENSIONS') ?? DEFAULT_EMBEDDING_DIMENSIONS);
    this.sendDimensions = isOn(config.get<string>('EMBEDDING_SEND_DIMENSIONS'));
    this.timeoutMs = Number(config.get<string>('EMBEDDING_TIMEOUT_MS') ?? 8000);

    if (this.available) {
      this.logger.log(
        `向量检索已启用：${this.model}（${this.dimensions} 维${this.sendDimensions ? '，请求里指定维度' : ''}）`,
      );
    }
  }

  get available(): boolean {
    return Boolean(this.baseUrl && this.apiKey && this.model);
  }

  /**
   * 把一段文本变成向量；不可用或失败时返回 null。
   * 调用方按「拿到 null 就走另一条路」处理，不需要 try/catch。
   */
  async embed(text: string): Promise<number[] | null> {
    if (!this.available) {
      return null;
    }

    const input = text.trim().slice(0, 1000);
    if (!input) {
      return null;
    }

    try {
      const response = await fetch(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          input,
          // 只有模型本身支持截断维度时才发：bge-m3 这类天然定维的模型收到这参数可能直接 400
          ...(this.sendDimensions ? { dimensions: this.dimensions } : {}),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        this.logger.warn(`向量接口返回 ${response.status}：${body.slice(0, 160)}`);
        return null;
      }

      const data = (await response.json()) as {
        data?: Array<{ embedding?: number[] }>;
      };
      const vector = data.data?.[0]?.embedding;

      if (!Array.isArray(vector) || vector.length === 0) {
        this.logger.warn('向量接口没有返回 embedding');
        return null;
      }
      if (Number.isFinite(this.dimensions) && vector.length !== this.dimensions) {
        this.logger.warn(
          `向量维度不匹配：返回 ${vector.length} 维，schema 是 ${this.dimensions} 维。检查 EMBEDDING_MODEL 与 EMBEDDING_DIMENSIONS`,
        );
        return null;
      }

      return vector;
    } catch (error) {
      this.logger.warn(`向量化失败：${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }
}

/** 环境变量里的开关：接受 1 / true / yes，其余一律当关闭 */
function isOn(raw: string | undefined): boolean {
  const value = (raw ?? '').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}