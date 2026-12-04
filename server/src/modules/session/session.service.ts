import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { ChatSession, ChatTurn, TurnRole } from './session.types.js';

/**
 * 最小可用的会话存储：进程内 Map。
 *
 * 之所以单独抽一层，是为了后续换持久化时不改业务代码：
 * 把这里的实现换成 Redis / Prisma，只要保持方法签名不变即可。
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  private readonly sessions = new Map<string, ChatSession>();

  /** 单会话最多保留多少条消息，防止长对话无限占内存（提示词侧另有限制） */
  private static readonly MAX_TURNS = 40;
  /** 空闲多久自动清理，简单版够用，避免内存只增不减 */
  private static readonly IDLE_TTL_MS = 2 * 60 * 60 * 1000;

  create(id?: string): ChatSession {
    this.pruneExpired();

    const now = Date.now();
    const session: ChatSession = {
      id: id ?? randomUUID(),
      createdAt: now,
      updatedAt: now,
      material: null,
      turns: [],
    };
    this.sessions.set(session.id, session);
    return session;
  }

  /**
   * 有 id 就复用；没有就新建。
   *
   * 有 id 但服务端不认识（进程重启过、或者客户端从 localStorage 恢复了上次的 id），
   * 就按这个 id 建一个空会话——id 是生词本的归属，换了 id 等于换个人。
   * 历史仍然会丢（内存版），但生词本在数据库里，还能接着用。
   */
  getOrCreate(id?: string): ChatSession {
    if (id) {
      const existing = this.sessions.get(id);
      if (existing) {
        return existing;
      }
      return this.create(id);
    }
    return this.create();
  }

  find(id: string): ChatSession | null {
    return this.sessions.get(id) ?? null;
  }

  appendTurn(id: string, role: TurnRole, content: string): ChatSession {
    const session = this.getOrCreate(id);
    const turn: ChatTurn = { role, content, createdAt: Date.now() };

    session.turns.push(turn);
    if (session.turns.length > SessionService.MAX_TURNS) {
      session.turns.splice(0, session.turns.length - SessionService.MAX_TURNS);
    }
    session.updatedAt = turn.createdAt;
    return session;
  }

  /** 传 null 表示清空材料 */
  setMaterial(id: string, material: string | null): ChatSession {
    const session = this.getOrCreate(id);
    session.material = material;
    session.updatedAt = Date.now();
    return session;
  }

  /** 清空对话但保留材料，用于「重新开始一轮练习」 */
  resetTurns(id: string): ChatSession {
    const session = this.getOrCreate(id);
    session.turns = [];
    session.updatedAt = Date.now();
    return session;
  }

  remove(id: string): void {
    this.sessions.delete(id);
  }

  /** 当前会话数量，测试与排查用 */
  get size(): number {
    return this.sessions.size;
  }

  private pruneExpired(): void {
    const deadline = Date.now() - SessionService.IDLE_TTL_MS;
    let removed = 0;
    for (const [id, session] of this.sessions) {
      if (session.updatedAt < deadline) {
        this.sessions.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.logger.debug(`清理空闲会话 ${removed} 个，剩余 ${this.sessions.size} 个`);
    }
  }
}