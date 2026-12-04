/**
 * 把一段英文按句子切开，供 TTS 逐句朗读和字幕高亮共用。
 * 最小版只处理 . ! ? 三种句末符号，缩写（Mr. 等）暂不特殊处理。
 */
export function splitSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized) {
    return []
  }

  const matches = normalized.match(/[^.!?]+[.!?]*/g) ?? []
  return matches.map((sentence) => sentence.trim()).filter(Boolean)
}