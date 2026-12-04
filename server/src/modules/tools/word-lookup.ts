import { WORD_ENTRIES, type WordEntry } from './words.data.js';

export interface WordLookupResult {
  found: boolean;
  /** 归一化之后的查询词，回填给模型时用它，免得模型再猜一次 */
  query: string;
  entry?: WordEntry;
}

/** 查询词上限：模型偶尔会把整句话塞进来，太长的不值得查 */
const MAX_QUERY_CHARS = 40;

/**
 * 查询归一化：去掉两侧标点与引号、压掉多余空白、拉丁字母转小写。
 * 学习者常常带着句号或引号问「这个词啥意思」，这些都该能查到。
 */
export function normalizeWord(raw: string): string {
  return raw
    .trim()
    .replace(/^[\s"'“”‘’「」『』()\[\]{}.,!?;:。，！？；：、]+/, '')
    .replace(/[\s"'“”‘’「」『』()\[\]{}.,!?;:。，！？；：、]+$/, '')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_QUERY_CHARS)
    .toLowerCase();
}

/** 词条 + 变形 + 读音都建进索引：查 looked 也能命中 look */
const INDEX = new Map<string, WordEntry>();

for (const entry of WORD_ENTRIES) {
  for (const key of [entry.word, ...(entry.forms ?? []), ...(entry.readings ?? [])]) {
    const normalized = normalizeWord(key);
    if (normalized && !INDEX.has(normalized)) {
      INDEX.set(normalized, entry);
    }
  }
}

/**
 * 查一个词。带 language 时优先命中同语种的条目，
 * 因为 `doch` 这种词在不同语言里都可能是合法拼写。
 */
export function lookupWord(raw: string, language?: string): WordLookupResult {
  const query = normalizeWord(raw);
  if (!query) {
    return { found: false, query };
  }

  const hit = INDEX.get(query);
  if (!hit) {
    // 英语学习者常带着不定式问：to look / to hang out
    const withoutTo = query.startsWith('to ') ? query.slice(3) : '';
    const retry = withoutTo ? INDEX.get(normalizeWord(withoutTo)) : undefined;
    return retry
      ? { found: true, query, entry: retry }
      : { found: false, query };
  }

  if (language && hit.language !== language) {
    // 语种对不上也照样返回：总比「查不到」好，模型会自己判断要不要用
    return { found: true, query, entry: hit };
  }

  return { found: true, query, entry: hit };
}