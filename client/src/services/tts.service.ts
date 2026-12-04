import { splitSentences } from '@/utils/text'

/**
 * 语音合成（TTS）服务。
 *
 * 与 asr.service 对称：组件只依赖 TtsProvider 接口。
 * 后续要换成第三方付费语音（音色更好、支持流式）时，新增实现替换 ttsProvider 即可。
 */

export interface TtsHandlers {
  /** 开始播放（整段）
   */
  onStart?: () => void
  /** 开始朗读第 index 句，用于字幕逐句高亮 */
  onSentence?: (index: number) => void
  /** 全部播放结束或被打断 */
  onEnd?: () => void
  /** 错误信息已中文化 */
  onError?: (message: string) => void
}

export interface TtsProvider {
  readonly supported: boolean
  /** 朗读一段英文，会打断上一次未播完的内容 */
  speak(text: string, handlers?: TtsHandlers): void
  /** 立即停止并清空队列 */
  stop(): void
}

/** 优先挑选的语音名称（不同系统叫法不同，命中任意一个就行） */
const PREFERRED_VOICE_HINTS = [
  'Google US English',
  'Microsoft Aria',
  'Microsoft Jenny',
  'Microsoft Guy',
  'Samantha',
  'Karen',
  'Daniel',
]

let cachedVoices: SpeechSynthesisVoice[] = []

function loadVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    return []
  }
  const voices = window.speechSynthesis.getVoices()
  if (voices.length > 0) {
    cachedVoices = voices
  }
  return cachedVoices
}

// 部分浏览器首次 getVoices() 返回空数组，要等 voiceschanged 事件
if (typeof window !== 'undefined' && window.speechSynthesis) {
  window.speechSynthesis.addEventListener('voiceschanged', () => {
    loadVoices()
  })
}

function pickEnglishVoice(): SpeechSynthesisVoice | undefined {
  const voices = loadVoices()
  const englishVoices = voices.filter((voice) => voice.lang.toLowerCase().startsWith('en'))
  if (englishVoices.length === 0) {
    return undefined
  }

  for (const hint of PREFERRED_VOICE_HINTS) {
    const matched = englishVoices.find((voice) => voice.name.includes(hint))
    if (matched) {
      return matched
    }
  }

  return englishVoices.find((voice) => voice.lang.toLowerCase().startsWith('en-us')) ?? englishVoices[0]
}

class WebSpeechTts implements TtsProvider {
  /** 每次播放递增，用来丢弃打断后迟到的回调 */
  private session = 0
  private sentences: string[] = []
  private handlers: TtsHandlers = {}

  get supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window
  }

  speak(text: string, handlers: TtsHandlers = {}): void {
    if (!this.supported) {
      handlers.onError?.('当前浏览器不支持语音播放，请使用 Chrome 或 Edge')
      return
    }

    this.stop()

    const sentences = splitSentences(text)
    if (sentences.length === 0) {
      return
    }

    this.session += 1
    this.sentences = sentences
    this.handlers = handlers
    this.speakAt(0, this.session)
  }

  stop(): void {
    this.session += 1
    this.sentences = []
    if (this.supported) {
      window.speechSynthesis.cancel()
    }
  }

  /** 逐句朗读：句子之间能拿到确定的边界，字幕高亮才准 */
  private speakAt(index: number, token: number): void {
    if (token !== this.session) {
      return
    }

    if (index >= this.sentences.length) {
      this.handlers.onEnd?.()
      return
    }

    const utterance = new SpeechSynthesisUtterance(this.sentences[index])
    utterance.lang = 'en-US'
    utterance.rate = 0.95
    utterance.pitch = 1

    const voice = pickEnglishVoice()
    if (voice) {
      utterance.voice = voice
    }

    utterance.onstart = () => {
      if (token !== this.session) {
        return
      }
      if (index === 0) {
        this.handlers.onStart?.()
      }
      this.handlers.onSentence?.(index)
    }

    utterance.onend = () => {
      if (token !== this.session) {
        return
      }
      this.speakAt(index + 1, token)
    }

    utterance.onerror = (event) => {
      if (token !== this.session) {
        return
      }
      // 主动 stop() 会触发 interrupted / canceled，不算错误
      if (event.error === 'interrupted' || event.error === 'canceled') {
        return
      }
      this.handlers.onError?.(`语音播放失败（${event.error}）`)
      this.handlers.onEnd?.()
    }

    window.speechSynthesis.speak(utterance)
  }
}

/** 全局唯一的 TTS 实例 */
export const ttsProvider: TtsProvider = new WebSpeechTts()