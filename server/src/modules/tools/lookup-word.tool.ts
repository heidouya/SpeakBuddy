import { Injectable } from '@nestjs/common';
import { lookupWord } from './word-lookup.js';
import type { AgentTool, ToolContext, ToolResult } from './tools.types.js';

/**
 * lookup_word：查一个词或固定搭配的释义与例句。
 *
 * 第一层是本地词表（`words.data.ts`），命中就是零延迟、零外部依赖。
 * 查不到时不是报错，而是把「我这儿没有」当成一条 observation 交还给模型，
 * 让模型用自己的知识回答——这条降级路径保证查词失败不会让整次对话失败。
 */
@Injectable()
export class LookupWordTool implements AgentTool {
  readonly definition = {
    type: 'function' as const,
    function: {
      name: 'lookup_word',
      description:
        '查一个单词或固定搭配的中文释义与例句。当学习者问某个词是什么意思、怎么用、有什么区别时，先调用这个工具，再根据返回结果作答。',
      parameters: {
        type: 'object',
        properties: {
          word: {
            type: 'string',
            description: '要查的那个词或短语，照学习者原话写，不要翻译成别的语言',
          },
        },
        required: ['word'],
        additionalProperties: false,
      },
    },
  };

  async execute(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const word = typeof args.word === 'string' ? args.word : '';

    if (!word.trim()) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          found: false,
          note: '这次没有给出要查的词。直接用你自己的知识回答；如果确实需要查词，再带上 word 参数调一次。',
        }),
      };
    }

    const result = lookupWord(word, context.language);

    if (!result.found || !result.entry) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          word: result.query,
          found: false,
          note: '本地词表里没有这个词。用你自己的知识给出简短释义和一个例句，只讲这一个词，不要编造搭配。',
        }),
      };
    }

    const entry = result.entry;
    return {
      outcome: 'ok',
      content: JSON.stringify({
        word: entry.word,
        language: entry.language,
        ...(entry.readings?.length ? { readings: entry.readings } : {}),
        meanings: entry.meanings,
        examples: entry.examples,
      }),
    };
  }
}