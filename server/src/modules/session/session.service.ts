import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SessionStore } from './session.store.js';
import { SESSION_STORE } from './session.tokens.js';
import type { StoredToolStep } from '../chat/trace.js';
import type { ChatSession, SessionMaterial, SessionScenario, TurnRole } from './session.types.js';

/**
 * 会话服务：只通过 `SESSION_STORE` 读写，不关心底层是内存还是 Postgres。
 *
 * 服务层定两条口径：
 * - 单会话最多保留多少条消息（超出丢最早的）；
 * - 空闲多久才清（落库后不能再按两小时清，否则等于白存）。
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  /** 单会话最多保留多少条消息，防止长对话无限占上下文（提示词侧另有限制） */
  private static readonly MAX_TURNS = 40;
  /** 空闲多久自动清理；落库后放宽到 90 天，内存实现同样按这个口径 */
  private static readonly IDLE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
  /** 清理扫描的最小间隔，避免每次请求都跑一遍 deleteMany */
  private static readonly PRUNE_INTERVAL_MS = 60 * 60 * 1000;

  private lastPruneAt = 0;
  /** 运行时情景卡：不落库，重启后随内存一起复位；键是会话 id */
  private readonly scenarioBySession = new Map<string, SessionScenario>();

  constructor(@Inject(SESSION_STORE) private readonly store: SessionStore) {}

  create(id?: string): Promise<ChatSession> {
    return this.getOrCreate(id);
  }

  /**
   * 有 id 就复用；没有就新建。
   *
   * 有 id 但服务端不认识（进程重启过、或者客户端从 localStorage 恢复了上次的 id），
   * 就按这个 id 建一个空会话——id 是生词本与会话历史的归属，换了 id 等于换个人。
   */
  async getOrCreate(id?: string): Promise<ChatSession> {
    await this.pruneIdleIfDue();
    return this.store.getOrCreate(id);
  }

  find(id: string): Promise<ChatSession | null> {
    return this.store.find(id);
  }

  async appendTurn(
    id: string,
    role: TurnRole,
    content: string,
    toolCalls?: StoredToolStep[],
  ): Promise<ChatSession> {
    const session = await this.store.appendTurn(id, role, content, toolCalls);
    await this.store.trimTurns(id, SessionService.MAX_TURNS);
    return (await this.store.find(id)) ?? session;
  }

  /** 传 null 表示清空材料 */
  setMaterial(id: string, material: SessionMaterial | null): Promise<ChatSession> {
    return this.store.setMaterial(id, material);
  }

  /** 写入早期对话的滚动摘要；传 null 清空。`summaryUpTo` 是本次摘要已吸收的过时对话条数 */
  setSummary(id: string, summary: string | null, summaryUpTo: number | null): Promise<void> {
    return this.store.setSummary(id, summary, summaryUpTo);
  }

  /** 挂上当前角色扮演情景；传 null 回到自由对话 */
  setScenario(id: string, scenario: SessionScenario | null): void {
    if (scenario) {
      this.scenarioBySession.set(id, scenario);
    } else {
      this.scenarioBySession.delete(id);
    }
  }

  getScenario(id: string): SessionScenario | null {
    return this.scenarioBySession.get(id) ?? null;
  }

  /** 清空对话但保留材料，用于「重新开始一轮练习」 */
  resetTurns(id: string): Promise<ChatSession> {
    this.scenarioBySession.delete(id);
    return this.store.resetTurns(id);
  }

  remove(id: string): Promise<void> {
    this.scenarioBySession.delete(id);
    return this.store.remove(id);
  }

  private async pruneIdleIfDue(): Promise<void> {
    const now = Date.now();
    if (now - this.lastPruneAt < SessionService.PRUNE_INTERVAL_MS) {
      return;
    }
    this.lastPruneAt = now;

    const removed = await this.store.pruneIdle(now - SessionService.IDLE_TTL_MS);
    if (removed > 0) {
      this.logger.debug(`清理空闲会话 ${removed} 个`);
    }
  }
}
