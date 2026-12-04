import { Inject, Injectable } from '@nestjs/common';
import { EmbeddingService } from '../vocab/embedding.service.js';
import { VOCAB_STORE } from '../vocab/vocab.tokens.js';
import type { VocabStore } from '../vocab/vocab.types.js';
import type { AgentTool, ToolContext, ToolResult } from './tools.types.js';

const MAX_WORD_CHARS = 60;
const MAX_SENTENCE_CHARS = 400;

/**
 * save_vocab：把学习者要求记住的词连同出处句子存进生词本。
 *
 * 出处句子是必填的：没有语境的词条复习时用不上，模型也容易把「刚才那句」记错。
 * 缺句子时不硬存，而是回填一句说明让模型补齐——这比存一条空壳词条诚实。
 */
@Injectable()
export class SaveVocabTool implements AgentTool {
  readonly definition = {
    type: 'function' as const,
    function: {
      name: 'save_vocab',
      description:
        '把一个词连同它出现的原句存进学习者的生词本。当学习者说「记一下这个词」「帮我存到生词本」「这个我要背」时调用。同一个词重复保存会更新出处，不会重复占用。',
      parameters: {
        type: 'object',
        properties: {
          word: {
            type: 'string',
            description: '要记的词或固定搭配，用学习者说的那个词，不要翻译',
          },
          sentence: {
            type: 'string',
            description: '这个词出现的原句，照学习者刚才说的话原样抄，不要改写',
          },
          source: {
            type: 'string',
            description: '出处备注，例如「练习材料」或话题名；没有就不填',
          },
        },
        required: ['word', 'sentence'],
        additionalProperties: false,
      },
    },
  };

  constructor(
    @Inject(VOCAB_STORE) private readonly store: VocabStore,
    private readonly embedder: EmbeddingService,
  ) {}

  async execute(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const word = readText(args.word, MAX_WORD_CHARS);
    const sentence = readText(args.sentence, MAX_SENTENCE_CHARS);

    if (!word) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          saved: false,
          note: '没有给出要记的词。带上 word 参数再调一次。',
        }),
      };
    }

    if (!sentence) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          word,
          saved: false,
          note: '缺出处句子，这次没有存。请把学习者刚才说的那句话原样放进 sentence 再调一次；如果他只是说了一个孤立的词，就直接告诉他需要一句例句才能记。',
        }),
      };
    }

    const record = await this.store.save({
      sessionId: context.sessionId,
      word,
      language: context.language,
      sentence,
      source: readText(args.source, 80) || null,
      // 词和句子一起送去向量化：只嵌词，「在什么场景下用过」就丢了
      embedding: await this.embedder.embed(`${word}. ${sentence}`),
    });

    return {
      outcome: 'ok',
      content: JSON.stringify({
        saved: true,
        word: record.word,
        sentence: record.sentence,
        storedIn: this.store.kind,
        semantic: Boolean(this.store.supportsSemantic && this.embedder.available),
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