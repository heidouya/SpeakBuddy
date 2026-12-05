import type { StoredToolStep } from '../chat/trace.js'
import type { ChatSession, SessionMaterial, SessionScenario, TurnRole } from './session.types.js'

/**
 * 会话存储的抽象。
 *
 * 上层（SessionService）只认这个接口：配了 DATABASE_URL 走 Postgres，没配走进程内存。
 * 换存储时不动服务层代码；历史条数上限、空闲清理口径都在服务层定，store 只负责读写。
 */
export interface SessionStore {
  /** 用来在启动日志里说清「现在存在哪」 */
  readonly kind: 'postgres' | 'memory'

  /** 有 id 就复用；不认识的 id 按它建空会话（客户端从 localStorage 带回了上次的 id） */
  getOrCreate(id?: string): Promise<ChatSession>

  find(id: string): Promise<ChatSession | null>

  /** 追加一条消息，并把会话的最后活跃时间刷到当前；助手回复可带上工具轨迹 */
  appendTurn(
    id: string,
    role: TurnRole,
    content: string,
    toolCalls?: StoredToolStep[],
  ): Promise<ChatSession>

  /** 传 null 表示清空材料；对话历史不动 */
  setMaterial(id: string, material: SessionMaterial | null): Promise<ChatSession>

  /** 写入早期对话的滚动摘要；传 null 清空。`summaryUpTo` 是本次摘要已吸收的过时对话条数 */
  setSummary(id: string, summary: string | null, summaryUpTo: number | null): Promise<void>

  /** 挂上（或清空）当前角色扮演情景；传 null 回到自由对话，随会话一起落库 */
  setScenario(id: string, scenario: SessionScenario | null): Promise<ChatSession>

  /** 清空对话但保留材料，用于「重新开始一轮练习」 */
  resetTurns(id: string): Promise<ChatSession>

  remove(id: string): Promise<void>

  /** 只保留最近 max 条消息，超出的从最早开始删；max 小于 1 时视为不限制 */
  trimTurns(id: string, max: number): Promise<void>

  /** 删除最后活跃早于 cutoffMs 的会话（消息随外键级联删掉），返回清理条数 */
  pruneIdle(cutoffMs: number): Promise<number>
}
