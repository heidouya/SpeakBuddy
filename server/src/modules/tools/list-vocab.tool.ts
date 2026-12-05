import { Inject, Injectable } from '@nestjs/common';
import { EmbeddingService } from '../vocab/embedding.service.js';
import { VOCAB_STORE } from '../vocab/vocab.tokens.js';
import type { VocabRecord, VocabStore } from '../vocab/vocab.types.js';
import type { AgentTool, ToolContext, ToolResult } from './tools.types.js';

/** 一次最多带多少条回来：全量倒给模型既贵又没必要，复习通常只挑几条 */
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
/** 每条出处句子的展示上限，长句子截断，省 token */
const SENTENCE_PREVIEW = 160;

/**
 * list_vocab：把生词本里的词带回来，供复习或「我存过什么」的提问使用。
 *
 * 空生词本不算错误，用 miss 表示「这里没有东西」：模型据此就不会编造
 * 「你存过这些词」，指标里也能把「查了但没有」和「查成功」分开。
 */
@Injectable()
export class ListVocabTool implements AgentTool {
  readonly definition = {
    type: 'function' as const,
    function: {
      name: 'list_vocab',
      description:
        '读出学习者的生词本里存过的词和出处句子。当学习者说「复习一下」「我存了哪些词」「上次记的词呢」时先调用它，再挑几个带进对话。如果他说的是某个话题或场景（例如「练练点咖啡的词」），把那个话题填进 topic。',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: `最多返回几条，默认 ${DEFAULT_LIMIT}，上限 ${MAX_LIMIT}`,
          },
          topic: {
            type: 'string',
            description:
              '想复习的话题或场景，用学习者原话里的说法（如「点咖啡」「工作汇报」）。填了就按语义挑最相关的词条；不填就按最近保存取。',
          },
        },
        additionalProperties: false,
      },
    },
  };

  constructor(
    @Inject(VOCAB_STORE) private readonly store: VocabStore,
    private readonly embedder: EmbeddingService,
  ) {}

  async execute(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const limit = clampLimit(args.limit);
    const topic = typeof args.topic === 'string' ? args.topic.trim().slice(0, 200) : '';

    // 传了话题就先试语义：这条路走不通（没配向量服务、没嵌过、库没装 pgvector）再按时间取
    const semantic = topic ? await this.trySemantic(context.sessionId, topic, limit) : null;
    const records = semantic ?? (await this.store.list(context.sessionId, limit));

    if (records.length === 0) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          count: 0,
          note: '生词本还是空的，没有可以复习的词。别编造词条，可以顺口问他想先记哪个词。',
        }),
      };
    }

    return {
      outcome: 'ok',
      content: JSON.stringify({
        count: records.length,
        matchedBy: semantic ? 'topic' : 'recent',
        ...(topic && !semantic ? { topicNote: '这次没能按话题挑，给的是最近保存的词。' } : {}),
        entries: records.map((record) => ({
          word: record.word,
          language: record.language,
          sentence: record.sentence.slice(0, SENTENCE_PREVIEW),
          savedAt: record.createdAt,
          status: record.status,
          reviewCount: record.reviewCount,
          lastReviewAt: record.lastReviewAt,
        })),
      }),
    };
  }

  /** 语义检索；任何一环不可用都返回 null，交给「按时间取」 */
  private async trySemantic(
    sessionId: string,
    topic: string,
    limit: number,
  ): Promise<VocabRecord[] | null> {
    if (!this.store.supportsSemantic || !this.embedder.available) {
      return null;
    }

    try {
      const vector = await this.embedder.embed(topic);
      if (!vector) {
        return null;
      }

      const records = await this.store.search(sessionId, vector, limit);
      // 搜到 0 条说明这些词还没嵌过向量，退回按时间取更有用
      return records.length > 0 ? records : null;
    } catch {
      // 库没装 pgvector、SQL 报错之类：语义只是增强，不能把「复习」整个弄挂
      return null;
    }
  }
}

/** 模型给的 limit 兜底：非数字、负数、过大都收回来 */
function clampLimit(raw: unknown): number {
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(value)));
}