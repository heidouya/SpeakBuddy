/** 复盘报告：与后端 report.ts 的 PracticeReport 对齐 */
export interface PracticeReport {
  sessionId: string
  turns: { user: number; assistant: number; total: number }
  scenario: { title: string } | null
  tools: {
    total: number
    byTool: Record<string, number>
    byOutcome: Record<string, number>
  }
  /** 本会话最不熟的几条存词 */
  weakWords: string[]
}
