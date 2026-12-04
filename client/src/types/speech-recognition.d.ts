/**
 * TypeScript 的 lib.dom 目前只内置了 SpeechRecognition 的事件与结果类型，
 * 没有声明构造函数和实例本身，这里补一份最小可用的全局声明。
 * 目的是让 asr.service.ts 有类型可用，运行时仍然用浏览器原生对象。
 */

interface SpeechRecognitionInstance extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: ((event: Event) => void) | null
  onend: ((event: Event) => void) | null
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null
  onresult: ((event: SpeechRecognitionEvent) => void) | null
  start(): void
  stop(): void
  abort(): void
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionInstance
}

interface Window {
  /** 标准名称，Chrome 早期版本以及部分浏览器只提供 webkit 前缀版本 */
  SpeechRecognition?: SpeechRecognitionConstructor
  webkitSpeechRecognition?: SpeechRecognitionConstructor
}