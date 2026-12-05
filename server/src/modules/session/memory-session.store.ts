import { randomUUID } from 'node:crypto';
import type { StoredToolStep } from '../chat/trace.js';
import {
  EMPTY_MATERIAL,
  type ChatSession,
  type SessionMaterial,
  type SessionScenario,
  type TurnRole,
} from './session.types.js';
import type { SessionStore } from './session.store.js';

/**
 * 进程内存版会话存储。
 *
 * 用途只有一个：没配 DATABASE_URL 时让功能完整可用（本地跑、演示、单测）。
 * 行为和 Postgres 版保持一致——不认识的 id 建空会话、材料与历史分开存、按时间排列，
 * 这样切换存储时上层看不到差别。
 */
export class MemorySessionStore implements SessionStore {
  readonly kind = 'memory' as const;

  private readonly sessions = new Map<string, ChatSession>();

  async getOrCreate(id?: string): Promise<ChatSession> {
    const resolved = id ?? randomUUID();
    const existing = this.sessions.get(resolved);
    if (existing) {
      return existing;
    }

    const now = Date.now();
    const session: ChatSession = {
      id: resolved,
      createdAt: now,
      updatedAt: now,
      material: { ...EMPTY_MATERIAL },
      summary: null,
      summaryUpTo: null,
      scenario: null,
      turns: [],
    };
    this.sessions.set(resolved, session);
    return session;
  }

  async find(id: string): Promise<ChatSession | null> {
    return this.sessions.get(id) ?? null;
  }

  async appendTurn(
    id: string,
    role: TurnRole,
    content: string,
    toolCalls?: StoredToolStep[],
  ): Promise<ChatSession> {
    const session = await this.getOrCreate(id);
    session.turns.push({
      role,
      content,
      createdAt: Date.now(),
      ...(toolCalls?.length ? { toolCalls } : {}),
    });
    session.updatedAt = Date.now();
    return session;
  }

  async setMaterial(id: string, material: SessionMaterial | null): Promise<ChatSession> {
    const session = await this.getOrCreate(id);
    session.material = material ? { ...material } : { ...EMPTY_MATERIAL };
    session.updatedAt = Date.now();
    return session;
  }

  async setSummary(id: string, summary: string | null, summaryUpTo: number | null): Promise<void> {
    const session = await this.getOrCreate(id);
    session.summary = summary;
    session.summaryUpTo = summaryUpTo;
  }

  async setScenario(id: string, scenario: SessionScenario | null): Promise<ChatSession> {
    const session = await this.getOrCreate(id);
    session.scenario = scenario ? { ...scenario } : null;
    session.updatedAt = Date.now();
    return session;
  }

  async resetTurns(id: string): Promise<ChatSession> {
    const session = await this.getOrCreate(id);
    session.turns = [];
    session.summary = null;
    session.summaryUpTo = null;
    session.updatedAt = Date.now();
    return session;
  }

  async remove(id: string): Promise<void> {
    this.sessions.delete(id);
  }

  async trimTurns(id: string, max: number): Promise<void> {
    if (max < 1) {
      return;
    }
    const session = this.sessions.get(id);
    if (!session || session.turns.length <= max) {
      return;
    }
    session.turns.splice(0, session.turns.length - max);
  }

  async pruneIdle(cutoffMs: number): Promise<number> {
    let removed = 0;
    for (const [id, session] of this.sessions) {
      if (session.updatedAt < cutoffMs) {
        this.sessions.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  /** 当前会话数量，测试与排查用 */
  get size(): number {
    return this.sessions.size;
  }
}
