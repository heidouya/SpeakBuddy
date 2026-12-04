/**
 * 支持的练习语种。
 *
 * 新增语种时只需要在这里加一条：识别语言、朗读语言、句末标点、界面示例都从这里取，
 * 组件和 service 里不要再出现写死的语言字符串。
 */

export type LanguageCode = 'en' | 'ja' | 'zh' | 'ko' | 'fr' | 'de'

export interface LanguageOption {
  code: LanguageCode
  /** 界面上的中文名 */
  label: string
  /** 语言自称，用于「示例句子」等场景 */
  nativeName: string
  /** BCP-47，传给语音识别 */
  asrLang: string
  /** BCP-47，传给语音合成 */
  ttsLang: string
  /** 视为句子结束的标点（含中文全角） */
  terminators: string
  /** 字幕区的空状态示例，帮用户开口 */
  example: string
  /** 是否已在界面上对外开放；未开放的语种只在内部验证 */
  released: boolean
}

export const LANGUAGES: LanguageOption[] = [
  {
    code: 'en',
    label: '英语',
    nativeName: 'English',
    asrLang: 'en-US',
    ttsLang: 'en-US',
    terminators: '.!?…',
    example: "Hi, I'd like to practice ordering coffee.",
    released: true,
  },
  {
    code: 'ja',
    label: '日语',
    nativeName: '日本語',
    asrLang: 'ja-JP',
    ttsLang: 'ja-JP',
    terminators: '。！？!?…',
    example: 'こんにちは、カフェで注文する練習をしたいです。',
    released: true,
  },
  {
    code: 'zh',
    label: '中文',
    nativeName: '中文',
    asrLang: 'zh-CN',
    ttsLang: 'zh-CN',
    terminators: '。！？!?…',
    example: '你好，我想练习在咖啡店点单。',
    released: false,
  },
  {
    code: 'ko',
    label: '韩语',
    nativeName: '한국어',
    asrLang: 'ko-KR',
    ttsLang: 'ko-KR',
    terminators: '.!?…',
    example: '안녕하세요, 카페에서 주문하는 연습을 하고 싶어요.',
    released: true,
  },
  {
    code: 'fr',
    label: '法语',
    nativeName: 'Français',
    asrLang: 'fr-FR',
    ttsLang: 'fr-FR',
    terminators: '.!?…',
    example: "Bonjour, je voudrais m'entraîner à commander un café.",
    released: true,
  },
  {
    code: 'de',
    label: '德语',
    nativeName: 'Deutsch',
    asrLang: 'de-DE',
    ttsLang: 'de-DE',
    terminators: '.!?…',
    example: 'Hallo, ich möchte üben, einen Kaffee zu bestellen.',
    released: true,
  },
]

export const DEFAULT_LANGUAGE: LanguageCode = 'en'

export function findLanguage(code: string | undefined): LanguageOption {
  return LANGUAGES.find((item) => item.code === code) ?? LANGUAGES[0]
}