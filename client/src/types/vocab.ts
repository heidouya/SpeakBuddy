/** 与后端 vocab.types.ts 对应 */
export interface VocabEntry {
  id: string
  word: string
  language: string
  /** 遇到这个词的那句话；复习时靠它还原语境 */
  sentence: string
  source: string | null
  /** ISO 时间串 */
  createdAt: string
}

export interface VocabListResponse {
  /** 存储类型：memory 意味着后端重启就没了，界面要如实说 */
  storage: 'postgres' | 'memory'
  count: number
  entries: VocabEntry[]
}