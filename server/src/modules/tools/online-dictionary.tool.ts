import { Injectable, Logger } from '@nestjs/common';
import type { AgentTool, ToolContext, ToolResult } from './tools.types.js';

/** 外部词典条目结构（只取我们要用的字段，其余忽略） */
interface DictionaryDefinition {
  definition?: string;
}

interface DictionaryMeaning {
  partOfSpeech?: string;
  definitions?: DictionaryDefinition[];
}

interface DictionaryEntry {
  word?: string;
  phonetic?: string;
  phonetics?: Array<{ text?: string }>;
  meanings?: DictionaryMeaning[];
}

const REQUEST_TIMEOUT_MS = 6000;
/** 每个词性只取第一条释义，避免回填给模型的 JSON 过长 */
const MAX_MEANINGS = 3;

/**
 * lookup_online：走真实 HTTP 的外部词典示例工具。
 *
 * 用来证明插件口不止能挂进程内本地实现——这个工具直接请求公开词典 API，
 * 超时 / 上游 5xx 抛错由 ToolsService 兜成 error observation；404（词典里没有）
 * 按 miss 回填，让模型用自己的知识作答。离线单测通过打桩 fetch，不触网。
 */
@Injectable()
export class OnlineDictionaryTool implements AgentTool {
  private readonly logger = new Logger(OnlineDictionaryTool.name);
  private readonly baseUrl: string;

  constructor() {
    this.baseUrl = process.env.DICTIONARY_BASE_URL ?? 'https://api.dictionaryapi.dev';
  }

  readonly definition = {
    type: 'function' as const,
    function: {
      name: 'lookup_online',
      description:
        '在线词典查英语单词的音标与英文释义。本地词表查不到、或学习者追问一个偏难/偏新的英语词时调用；返回权威词典条目，不要把它当成中文释义工具。',
      parameters: {
        type: 'object',
        properties: {
          word: {
            type: 'string',
            description: '要查的英语单词，照学习者原话写，不要翻译或变形',
          },
        },
        required: ['word'],
        additionalProperties: false,
      },
    },
  };

  async execute(args: Record<string, unknown>, _context: ToolContext): Promise<ToolResult> {
    const word = typeof args.word === 'string' ? args.word.trim() : '';

    if (!word) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          found: false,
          note: '这次没有给出要查的词。直接用你自己的知识回答；如果确实需要查词，再带上 word 参数调一次。',
        }),
      };
    }

    const entry = await this.fetchEntry(word);

    if (!entry) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          word,
          found: false,
          note: '在线词典里没有这个条目。用你自己的知识给出简短释义和一个例句，不要编造音标或词性。',
        }),
      };
    }

    const phonetic =
      entry.phonetic ?? entry.phonetics?.find((item) => item.text)?.text ?? '';
    const meanings = (entry.meanings ?? [])
      .slice(0, MAX_MEANINGS)
      .map((meaning) => ({
        pos: meaning.partOfSpeech ?? '',
        definition: meaning.definitions?.[0]?.definition ?? '',
      }))
      .filter((item) => item.definition);

    if (meanings.length === 0) {
      return {
        outcome: 'miss',
        content: JSON.stringify({
          word,
          found: false,
          note: '词典条目里没有可用释义。用你自己的知识作答，不要编造。',
        }),
      };
    }

    this.logger.debug(`在线词典命中 ${word}（${meanings.length} 条释义）`);
    return {
      outcome: 'ok',
      content: JSON.stringify({ word, ...(phonetic ? { phonetic } : {}), meanings }),
    };
  }

  /** 请求外部词典；404 返回 null，其余网络/上游问题抛错交给上层兜底 */
  private async fetchEntry(word: string): Promise<DictionaryEntry | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(
        `${this.baseUrl}/api/v2/entries/en/${encodeURIComponent(word)}`,
        {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        },
      );

      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`dictionary upstream responded ${response.status}`);
      }

      const data = (await response.json()) as DictionaryEntry[];
      return Array.isArray(data) ? data[0] ?? null : null;
    } finally {
      clearTimeout(timer);
    }
  }
}
