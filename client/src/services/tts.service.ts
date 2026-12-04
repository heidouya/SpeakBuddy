import { hasSpokenContent, speakableText, takeCompleteSentences } from '@/utils/text'
import { DEFAULT_LANGUAGE, findLanguage, type LanguageCode } from '@/types/language'

/**
 * 语音合成（TTS）服务。
 *
 * 与 asr.service 对称：组件只依赖 TtsProvider 接口。
 * 后续要换成第三方付费语音（音色更好、支持流式）时，新增实现替换 ttsProvider 即可。
 */

export interface TtsStartOptions {
  /** 要朗读的语种，不传按英语 */
  language?: LanguageCode
}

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

/**
 * 一段「边收边说」的朗读。
 *
 * 模型还在吐字时先把完整的句子念掉，剩下的半句留在缓冲里等下文，
 * 这样开口时间只取决于第一句话什么时候成型，不用等整段回复。
 */
export interface TtsStream {
  /** 追加新到的文本；内部攒够一句就念一句 */
  append(chunk: string): void
  /** 文本到齐了：把缓冲里的半句也念掉，念完触发 onEnd */
  end(): void
  /** 立刻停掉这段朗读 */
  stop(): void
}

export interface TtsProvider {
  readonly supported: boolean
  /** 朗读一段已经在手上的完整文本，会打断上一次未播完的内容 */
  speak(text: string, handlers?: TtsHandlers, options?: TtsStartOptions): void
  /** 开一段可追加的朗读，文本可以陆续喂进来 */
  startStream(handlers?: TtsHandlers, options?: TtsStartOptions): TtsStream
  /** 立即停止并清空队列 */
  stop(): void
  /** 当前系统是否装了该语种的语音包，用于提前提示用户 */
  hasVoice(language?: LanguageCode): Promise<boolean>
}

/** 各语种优先挑选的语音名称（不同系统叫法不同，命中任意一个就行） */
const PREFERRED_VOICE_HINTS: Record<string, string[]> = {
  en: ['Google US English', 'Microsoft Aria', 'Microsoft Jenny', 'Microsoft Guy', 'Samantha', 'Karen', 'Daniel'],
  ja: ['Google 日本語', 'Microsoft Nanami', 'Microsoft Keita', 'Kyoko', 'Otoya', 'O-ren'],
  zh: ['Google 普通话', 'Microsoft Xiaoxiao', 'Microsoft Yunxi', 'Tingting', 'Ting-Ting', 'Mei-Jia', 'Huihui'],
  ko: ['Google 한국의', 'Microsoft SunHi', 'Microsoft InJoon', 'Yuna', 'Sora', 'Heami'],
  fr: ['Google français', 'Microsoft Denise', 'Microsoft Vivienne', 'Microsoft Henri', 'Thomas', 'Hortense'],
  de: ['Google Deutsch', 'Microsoft Katja', 'Microsoft Conrad', 'Microsoft Amala', 'Anna', 'Markus'],
}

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

/** 语音列表可能异步加载，给它一点时间；超时就用现有结果 */
function waitForVoices(timeout = 800): Promise<SpeechSynthesisVoice[]> {
  const ready = loadVoices()
  if (ready.length > 0) {
    return Promise.resolve(ready)
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = (): void => {
      if (settled) {
        return
      }
      settled = true
      resolve(loadVoices())
    }

    window.speechSynthesis?.addEventListener('voiceschanged', finish, { once: true })
    window.setTimeout(finish, timeout)
  })
}

/** 按语种挑音色：先按语言前缀过滤，再优先取常见的高质量音色 */
function pickVoice(voices: SpeechSynthesisVoice[], ttsLang: string, language: LanguageCode): SpeechSynthesisVoice | undefined {
  const prefix = ttsLang.split('-')[0].toLowerCase()
  const candidates = voices.filter((voice) => voice.lang.toLowerCase().startsWith(prefix))
  if (candidates.length === 0) {
    return undefined
  }

  const exact = candidates.find((voice) => voice.lang.toLowerCase() === ttsLang.toLowerCase())
  if (exact) {
    return exact
  }

  for (const hint of PREFERRED_VOICE_HINTS[language] ?? []) {
    const matched = candidates.find((voice) => voice.name.includes(hint))
    if (matched) {
      return matched
    }
  }

  return candidates[0]
}

function missingVoiceHint(language: LanguageCode): string {
  const label = findLanguage(language).label
  return `当前设备没有安装${label}语音包，暂时只能看文字。可以在系统设置里添加${label}语音后重新进入页面。`
}

/** 不发声的句子也要占一点时间，字幕高亮才看得出来在往前读 */
function silentDelay(sentence: string): number {
  return Math.min(1200, 350 + sentence.length * 45)
}

/** 空实现：浏览器不支持语音时给调用方一个能安全调用的对象 */
const NOOP_STREAM: TtsStream = {
  append: () => {},
  end: () => {},
  stop: () => {},
}

class WebSpeechTts implements TtsProvider {
  /** 每次播放递增，用来丢弃打断后迟到的回调 */
  private session = 0
  /** 待念的句子队列，按顺序念 */
  private queue: string[] = []
  /** 还没凑成整句的尾巴，等下文补齐再念 */
  private pendingText = ''
  private handlers: TtsHandlers = {}
  private voice: SpeechSynthesisVoice | undefined
  private ttsLang = 'en-US'
  private languageCode: LanguageCode = DEFAULT_LANGUAGE
  /** 已经占住播放位（在查音色、或者在念），pump 不能重入。
   * 从置位到「这一句念完」之间都不释放，否则两段文字同时到达会把同一句念两遍 */
  private busy = false
  /** 文本已经到齐，队列念完就结束 */
  private ended = false
  /** onStart 只报一次 */
  private started = false
  /** 音色只查一次，查不到就整段放弃 */
  private voiceChecked = false
  /** 本段朗读已经排到第几句，用来给字幕高亮编号 */
  private offset = 0

  get supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window
  }

  async hasVoice(language: LanguageCode = DEFAULT_LANGUAGE): Promise<boolean> {
    if (!this.supported) {
      return false
    }
    const option = findLanguage(language)
    const voices = await waitForVoices()
    return Boolean(pickVoice(voices, option.ttsLang, option.code))
  }

  speak(text: string, handlers: TtsHandlers = {}, options: TtsStartOptions = {}): void {
    const stream = this.startStream(handlers, options)
    stream.append(text)
    stream.end()
  }

  startStream(handlers: TtsHandlers = {}, options: TtsStartOptions = {}): TtsStream {
    if (!this.supported) {
      handlers.onError?.('当前浏览器不支持语音播放，请使用 Chrome 或 Edge')
      return NOOP_STREAM
    }

    this.stop()

    const language = findLanguage(options.language)
    this.session += 1
    const token = this.session
    this.handlers = handlers
    this.ttsLang = language.ttsLang
    this.languageCode = language.code
    this.queue = []
    this.pendingText = ''
    this.busy = false
    this.ended = false
    this.started = false
    this.voiceChecked = false
    this.offset = 0
    this.voice = undefined

    // 每段朗读都带自己的 token：被打断后迟到的回调一律丢弃
    return {
      append: (chunk) => {
        if (token === this.session) {
          this.appendText(chunk, language.code, token)
        }
      },
      end: () => {
        if (token === this.session) {
          this.finishStream(token)
        }
      },
      stop: () => {
        if (token === this.session) {
          this.stop()
        }
      },
    }
  }

  stop(): void {
    this.session += 1
    this.queue = []
    this.pendingText = ''
    this.busy = false
    this.ended = false
    if (this.supported) {
      window.speechSynthesis.cancel()
    }
  }

  /** 把新到的文本切成「能念的整句」和「还没说完的半句」 */
  private appendText(chunk: string, language: LanguageCode, token: number): void {
    this.pendingText += chunk

    const { ready, rest } = takeCompleteSentences(this.pendingText, language)
    this.pendingText = rest

    if (ready.length === 0) {
      return
    }

    for (const sentence of ready) {
      this.queue.push(sentence)
    }
    void this.pump(token)
  }

  private finishStream(token: number): void {
    const rest = this.pendingText.trim()
    this.pendingText = ''
    if (rest) {
      this.queue.push(rest)
    }
    this.ended = true
    void this.pump(token)
  }

  /** 队列里还有就念下一句；没声音可念的句子占一点时间，字幕照常往前走 */
  private async pump(token: number): Promise<void> {
    if (token !== this.session || this.busy) {
      return
    }
    this.busy = true

    if (!this.voiceChecked) {
      this.voiceChecked = true
      const voices = await waitForVoices()
      if (token !== this.session) {
        return
      }

      const voice = pickVoice(voices, this.ttsLang, this.languageCode)
      if (!voice) {
        // 宁可不出声，也不要用别的语种音色去念，听起来完全是乱的
        this.queue = []
        this.ended = false
        this.busy = false
        this.handlers.onError?.(missingVoiceHint(this.languageCode))
        return
      }
      this.voice = voice
    }

    if (this.queue.length === 0) {
      this.busy = false
      if (this.ended && this.started) {
        this.ended = false
        this.handlers.onEnd?.()
      }
      return
    }

    const sentence = this.queue.shift() as string
    const index = this.offset
    this.offset += 1

    // 引号里夹着练习语种念不出来的文字（比如英语回复引一句中文）就不发声，
    // 但字幕高亮照常往前走，免得高亮停在上句、也免得句子被跳过
    const spoken = speakableText(sentence, this.languageCode)
    if (!spoken || !hasSpokenContent(spoken)) {
      this.reportStart()
      this.handlers.onSentence?.(index)
      window.setTimeout(() => {
        if (token !== this.session) {
          return
        }
        this.busy = false
        void this.pump(token)
      }, silentDelay(sentence))
      return
    }

    const utterance = new SpeechSynthesisUtterance(spoken)
    utterance.lang = this.ttsLang
    utterance.rate = 0.95
    utterance.pitch = 1

    if (this.voice) {
      utterance.voice = this.voice
    }

    utterance.onstart = () => {
      if (token !== this.session) {
        return
      }
      this.reportStart()
      this.handlers.onSentence?.(index)
    }

    utterance.onend = () => {
      if (token !== this.session) {
        return
      }
      this.busy = false
      void this.pump(token)
    }

    utterance.onerror = (event) => {
      if (token !== this.session) {
        return
      }
      // 主动 stop() 会触发 interrupted / canceled，不算错误
      if (event.error === 'interrupted' || event.error === 'canceled') {
        return
      }
      this.busy = false
      this.queue = []
      this.ended = false
      this.handlers.onError?.(`语音播放失败（${event.error}）`)
      this.handlers.onEnd?.()
    }

    window.speechSynthesis.speak(utterance)
  }

  private reportStart(): void {
    if (this.started) {
      return
    }
    this.started = true
    this.handlers.onStart?.()
  }
}

/** 全局唯一的 TTS 实例 */
export const ttsProvider: TtsProvider = new WebSpeechTts()
