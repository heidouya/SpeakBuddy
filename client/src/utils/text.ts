import { findLanguage, type LanguageCode } from '@/types/language'

function escapeForClass(chars: string): string {
  return chars.replace(/[\\\]^-]/g, '\\$&')
}

/**
 * 把一段文本按句子切开，供 TTS 逐句朗读和字幕高亮共用。
 *
 * 标点集合按语种取：英文只认 . ! ?，中文和日文还要认 。！？，
 * 否则整段会被当成一句，字幕高亮和逐句朗读都会失效。
 * 句末的引号、括号会跟着前一句走。
 */
export function splitSentences(text: string, language: LanguageCode = 'en'): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized) {
    return []
  }

  const terminators = escapeForClass(findLanguage(language).terminators)
  const pattern = new RegExp(`[^${terminators}]+[${terminators}]*[”’」』）)]*`, 'g')
  const matches = normalized.match(pattern) ?? []
  return matches.map((sentence) => sentence.trim()).filter(Boolean)
}

/** 成对引号：中文圆引号、直角引号、英文弯引号、直引号、德语反引号。单引号不参与，会和 I'm / it's 混淆 */
const QUOTE_PATTERN = /[“「『‘][^”」』’]*[”」』’]|„[^“”]*[“”]|"[^"]*"/g

const SCRIPT_PATTERNS = {
  kana: /[\u3040-\u30ff]/,
  hangul: /[\uac00-\ud7af\u1100-\u11ff]/,
  han: /[\u3400-\u4dbf\u4e00-\u9fff]/,
} as const

type ScriptName = keyof typeof SCRIPT_PATTERNS

/**
 * 各语种音色念不出来的文字体系。
 * 日语和中文本来就混用汉字，所以日语只排韩文，中文只排假名和韩文；
 * 拉丁语系音色遇到中日韩文字基本读不出来，整段都排掉。
 */
const UNSPEAKABLE_SCRIPTS: Record<LanguageCode, ScriptName[]> = {
  en: ['kana', 'hangul', 'han'],
  fr: ['kana', 'hangul', 'han'],
  de: ['kana', 'hangul', 'han'],
  ja: ['hangul'],
  zh: ['kana', 'hangul'],
  ko: ['kana', 'han'],
}

/** 中日韩连续字符，拉丁语系朗读时整段去掉，连没加引号的残留一起清掉 */
const CJK_RUN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/g
const LATIN_LANGUAGES: LanguageCode[] = ['en', 'fr', 'de']

/**
 * 得到「这一步该念什么」的文本，与字幕共用同一份切句结果。
 *
 * 模型回声学习者原话时可能夹进另一种文字（比如英语回复里引一句中文），
 * 这种片段用练习语种音色念出来是乱码，但字幕要照常显示，所以只在朗读这一侧剔除。
 * 同一语种的引用（英语回复里引英文）会保留，那是正常引语。
 */
export function speakableText(text: string, language: LanguageCode = 'en'): string {
  const blocked = UNSPEAKABLE_SCRIPTS[language] ?? []

  let stripped = text.replace(QUOTE_PATTERN, (quote) => {
    const hit = blocked.some((name) => SCRIPT_PATTERNS[name].test(quote))
    return hit ? ' ' : quote
  })

  // 模型不一定会加引号，拉丁语系回复里剩下的中日韩字符同样念不出来
  if (LATIN_LANGUAGES.includes(language)) {
    stripped = stripped.replace(CJK_RUN, ' ')
  }

  if (stripped === text) {
    return text
  }

  return stripped
    .replace(/[\s—–\-:：,，;；、]+([.!?。！？])/g, '$1')
    .replace(/\s+([,.!?;:，。！？；：、])/g, '$1')
    .replace(/([,，;；:：、])\s*(?=[,，;；:：、])/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s—–\-:：,，;；、]+$/, '')
    .trim()
}

/** 还剩不剩能念的内容：去掉引用后可能只剩标点 */
export function hasSpokenContent(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text)
}