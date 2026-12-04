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