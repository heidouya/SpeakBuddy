/** 与后端 vocab.types.ts 对应；掌握度三档：刚存 / 练过 / 已掌握 */
export type ReviewStatus = 'new' | 'reviewing' | 'mastered'

export interface VocabEntry {
  id: string
  word: string
  language: string
  /** 遇到这个词的那句话；复习时靠它还原语境 */
  sentence: string
  source: string | null
  /** ISO 时间串 */
  createdAt: string
  /** 复习掌握度，默认 new */
  status: ReviewStatus
  /** 复习过几次；每次带反馈的复习都累加 */
  reviewCount: number
  /** 最近一次复习的 ISO 时间串；没复习过为 null */
  lastReviewAt: string | null
}

export interface VocabListResponse {
  /** 存储类型：memory 意味着后端重启就没了，界面要如实说 */
  storage: 'postgres' | 'memory'
  count: number
  entries: VocabEntry[]
}
