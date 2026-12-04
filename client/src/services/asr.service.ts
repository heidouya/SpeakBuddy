/**
 * 语音识别（ASR）服务。
 *
 * 对外只暴露 AsrProvider 接口，组件不关心底层是浏览器原生 API 还是第三方服务。
 * 后续要换成付费 ASR（讯飞、Azure、阿里云等）时，新增一个实现类替换 asrProvider 即可，
 * 录音组件和对话逻辑都不用改。
 */

import { findLanguage, type LanguageCode } from '@/types/language'

export interface AsrResult {
  /** 识别出的文本片段 */
  transcript: string
  /** true 表示这段已定稿，false 表示还在实时变化（interim） */
  isFinal: boolean
}

export interface AsrHandlers {
  onStart?: () => void
  /** 识别结果会多次回调：先 interim，后 final */
  onResult?: (result: AsrResult) => void
  /** 错误信息已转成可直接展示给用户的中文 */
  onError?: (message: string) => void
  /** 识别结束（正常停止或浏览器自动停止） */
  onEnd?: () => void
}

export interface StartAsrOptions {
  /** 要识别的语种，不传按英语 */
  language?: LanguageCode
}

export interface AsrProvider {
  /** 当前环境是否支持语音识别 */
  readonly supported: boolean
  /** 开始识别，返回是否成功启动 */
  start(handlers: AsrHandlers, options?: StartAsrOptions): boolean
  /** 停止识别，会把已听到的内容定稿后触发 onEnd */
  stop(): void
  /** 直接放弃本次识别，不保留未定稿内容 */
  abort(): void
}

/** 浏览器错误码 → 用户能看懂的中文提示 */
const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': '麦克风权限被拒绝，请点击地址栏的麦克风图标重新允许',
  'service-not-allowed': '浏览器未开放语音识别服务，请更换 Chrome 或 Edge',
  'no-speech': '没有听到声音，请再试一次',
  'audio-capture': '没有检测到可用的麦克风设备',
  network: '语音识别服务网络异常，请稍后重试',
  aborted: '录音已取消',
}

function getRecognitionConstructor(): SpeechRecognitionConstructor | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }
  return window.SpeechRecognition ?? window.webkitSpeechRecognition
}

class WebSpeechAsr implements AsrProvider {
  private recognition: SpeechRecognitionInstance | null = null
  private handlers: AsrHandlers = {}
  private running = false

  get supported(): boolean {
    return Boolean(getRecognitionConstructor())
  }

  start(handlers: AsrHandlers, options: StartAsrOptions = {}): boolean {
    if (this.running) {
      return true
    }

    const Recognition = getRecognitionConstructor()
    if (!Recognition) {
      handlers.onError?.('当前浏览器不支持语音识别，请使用 Chrome 或 Edge')
      return false
    }

    const recognition = new Recognition()
    recognition.lang = findLanguage(options.language).asrLang
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    recognition.onstart = () => {
      this.running = true
      this.handlers.onStart?.()
    }

    recognition.onresult = (event) => {
      let interim = ''
      let finalText = ''

      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        const transcript = result[0]?.transcript ?? ''
        if (result.isFinal) {
          finalText += transcript
        } else {
          interim += transcript
        }
      }

      if (finalText.trim()) {
        this.handlers.onResult?.({ transcript: finalText.trim(), isFinal: true })
      }
      if (interim.trim()) {
        this.handlers.onResult?.({ transcript: interim.trim(), isFinal: false })
      }
    }

    recognition.onerror = (event) => {
      // 用户主动停止时浏览器也会抛 aborted，这种不算异常
      if (event.error === 'aborted') {
        return
      }
      this.handlers.onError?.(ERROR_MESSAGES[event.error] ?? `语音识别出错（${event.error}）`)
    }

    recognition.onend = () => {
      this.running = false
      this.recognition = null
      this.handlers.onEnd?.()
    }

    this.recognition = recognition
    this.handlers = handlers

    try {
      recognition.start()
    } catch {
      // 连续快速点击时浏览器可能抛 InvalidStateError，忽略即可
      this.recognition = null
      return false
    }
    return true
  }

  stop(): void {
    this.recognition?.stop()
  }

  abort(): void {
    this.recognition?.abort()
  }
}

/** 全局唯一的 ASR 实例，组件直接 import 使用 */
export const asrProvider: AsrProvider = new WebSpeechAsr()