import { Inject, Injectable } from '@nestjs/common';
import { VOCAB_STORE } from '../vocab/vocab.tokens.js';
import type { ReviewResult, VocabStore } from '../vocab/vocab.types.js';
import type { AgentTool, ToolContext, ToolResult } from './tools.types.js';

const MAX_WORD_CHARS = 60;
const RESULTS: readonly ReviewResult[] = ['known', 'unsure', 'unknown'];

/**
 * mark_reviewed：一次复习反馈回写掌握度。
 *
 * 复习闭环的最后一步：带练之后按学习者表现把词推到下一档或退回，
 * 同时累加复习次数、记最近复习时间。词不在生词本里算 miss，
 * 模型据此不要假装存过；工具本身不判断「答得好不好」，那是对话里的事。
 */
@Injectable()
export class MarkReviewedTool implements AgentTool {
  readonly definition = {
    type: 'function' as const,
    function: {
      name: 'mark_reviewed',
      description:
        '复习之后回写一个生词的掌握度。学习者能说对或认得用 known；迟疑、不太确定用 unsure；想不起来或说错用 unknown。只对刚才在对话里练过、且已经在生词本里的词调用。',
      parameters: {
        type: 'object',
        properties: {
          word: {
            type: 'string',
            description: '要回写的词或搭配，用词形，不要翻译',
          },
          result: {
            type: 'string',
            enum: ['known', 'unsure', 'unknown'],
            description: '本次复习表现：known 认得 / unsure 不熟 / unknown 想不起来',
          },
        },
        required: ['word', 'result'],
        additionalProperties: false,
      },
    },
  };

  constructor(@Inject(VOCAB_STORE) private readonly store: VocabStore) {}

  async execute(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const word = readText(args.word, MAX_WORD_CHARS);
    const result = RESULTS.includes(args.result as ReviewResult)
      ? (args.result as ReviewResult)
      : null;

    if (!word || !result) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          recorded: false,
          note: '缺 word 或合法 result（known / unsure / unknown）。带上参数再调一次。',
        }),
      };
    }

    const record = await this.store.markReviewed(context.sessionId, word, context.language, result);
    if (!record) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          recorded: false,
          word,
          note: '这条词不在生词本里，不要编造复习记录；可以顺口问他想不想把它存下来。',
        }),
      };
    }

    return {
      outcome: 'ok',
      content: JSON.stringify({
        recorded: true,
        word: record.word,
        status: record.status,
        reviewCount: record.reviewCount,
        lastReviewAt: record.lastReviewAt,
      }),
    };
  }
}

/** 取一个字符串参数并截断：模型偶尔会把整段话塞进来 */
function readText(value: unknown, max: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, max);
}
