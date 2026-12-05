import { randomUUID } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StoredToolStep } from '../chat/trace.js';
import {
  EMPTY_MATERIAL,
  type ChatSession,
  type ChatTurn,
  type SessionMaterial,
  type SessionScenario,
  type TurnRole,
} from './session.types.js';
import type { SessionStore } from './session.store.js';

/** 数据库里的一行会话，字段名与 schema.prisma 对齐 */
interface SessionRow {
  id: string;
  createdAt: Date;
  lastActiveAt: Date;
  materialName: string | null;
  materialKind: string | null;
  materialText: string | null;
  materialUploadedAt: Date | null;
  summary: string | null;
  summaryUpTo: number | null;
  scenario: unknown;
}

interface MessageRow {
  id: string;
  role: string;
  content: string;
  createdAt: Date;
  toolCalls: unknown;
}

function parseScenario(value: unknown): SessionScenario | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const o = value as Record<string, unknown>;
  if (typeof o.title !== 'string' || typeof o.situation !== 'string') {
    return null;
  }
  return {
    id: typeof o.id === 'string' ? o.id : 'custom',
    title: o.title,
    situation: o.situation,
    learnerRole: typeof o.learnerRole === 'string' ? o.learnerRole : 'Learner',
    buddyRole: typeof o.buddyRole === 'string' ? o.buddyRole : 'Practice partner',
    goal: typeof o.goal === 'string' ? o.goal : '',
  };
}

function toMaterial(row: SessionRow): SessionMaterial {
  return {
    name: row.materialName,
    kind: row.materialKind,
    text: row.materialText,
    uploadedAt: row.materialUploadedAt?.getTime() ?? null,
  };
}

function toTurn(row: MessageRow): ChatTurn {
  const turn: ChatTurn = {
    role: row.role as TurnRole,
    content: row.content,
    createdAt: row.createdAt.getTime(),
  };
  const toolCalls = Array.isArray(row.toolCalls)
    ? (row.toolCalls as StoredToolStep[])
    : undefined;
  if (toolCalls?.length) {
    turn.toolCalls = toolCalls;
  }
  return turn;
}

/**
 * Postgres 版会话存储。
 *
 * 会话一行、消息多行；材料挂在会话行上（一个会话只挂一份，不单独拆表）。
 * 消息随会话外键级联删除；历史条数上限在服务层定，store 只按指令裁剪。
 */
export class PrismaSessionStore implements SessionStore {
  readonly kind = 'postgres' as const;

  constructor(private readonly prisma: PrismaService) {}

  async getOrCreate(id?: string): Promise<ChatSession> {
    const resolved = id ?? randomUUID();
    await this.prisma.client.session.upsert({
      where: { id: resolved },
      create: { id: resolved },
      update: {},
    });
    return this.load(resolved);
  }

  async find(id: string): Promise<ChatSession | null> {
    const row = await this.prisma.client.session.findUnique({ where: { id } });
    if (!row) {
      return null;
    }
    return this.toSession(row, await this.loadTurns(id));
  }

  async appendTurn(
    id: string,
    role: TurnRole,
    content: string,
    toolCalls?: StoredToolStep[],
  ): Promise<ChatSession> {
    await this.prisma.client.session.upsert({
      where: { id },
      create: { id },
      update: { lastActiveAt: new Date() },
    });
    await this.prisma.client.message.create({
      data: {
        sessionId: id,
        role,
        content,
        ...(toolCalls?.length ? { toolCalls: toolCalls as object } : {}),
      },
    });
    return this.load(id);
  }

  async setMaterial(id: string, material: SessionMaterial | null): Promise<ChatSession> {
    const next = material ?? EMPTY_MATERIAL;
    await this.prisma.client.session.upsert({
      where: { id },
      create: {
        id,
        materialName: next.name,
        materialKind: next.kind,
        materialText: next.text,
        materialUploadedAt: next.uploadedAt ? new Date(next.uploadedAt) : null,
        lastActiveAt: new Date(),
      },
      update: {
        materialName: next.name,
        materialKind: next.kind,
        materialText: next.text,
        materialUploadedAt: next.uploadedAt ? new Date(next.uploadedAt) : null,
        lastActiveAt: new Date(),
      },
    });
    return this.load(id);
  }

  async setSummary(id: string, summary: string | null, summaryUpTo: number | null): Promise<void> {
    await this.prisma.client.session.upsert({
      where: { id },
      create: { id, summary, summaryUpTo },
      update: { summary, summaryUpTo },
    });
  }

  async setScenario(id: string, scenario: SessionScenario | null): Promise<ChatSession> {
    const scenarioValue = scenario ? (scenario as object) : Prisma.JsonNull;
    await this.prisma.client.session.upsert({
      where: { id },
      create: { id, scenario: scenarioValue, lastActiveAt: new Date() },
      update: { scenario: scenarioValue, lastActiveAt: new Date() },
    });
    return this.load(id);
  }

  async resetTurns(id: string): Promise<ChatSession> {
    await this.prisma.client.message.deleteMany({ where: { sessionId: id } });
    await this.prisma.client.session.update({
      where: { id },
      data: { summary: null, summaryUpTo: null, lastActiveAt: new Date() },
    });
    return this.load(id);
  }

  async remove(id: string): Promise<void> {
    await this.prisma.client.session.delete({ where: { id } }).catch(() => undefined);
  }

  async trimTurns(id: string, max: number): Promise<void> {
    if (max < 1) {
      return;
    }
    const rows = await this.prisma.client.message.findMany({
      where: { sessionId: id },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (rows.length <= max) {
      return;
    }
    const stale = rows.slice(0, rows.length - max).map((row) => row.id);
    await this.prisma.client.message.deleteMany({ where: { id: { in: stale } } });
  }

  async pruneIdle(cutoffMs: number): Promise<number> {
    const result = await this.prisma.client.session.deleteMany({
      where: { lastActiveAt: { lt: new Date(cutoffMs) } },
    });
    return result.count;
  }

  /** 读回会话及其全部消息；调用方负责条数上限 */
  private async load(id: string): Promise<ChatSession> {
    const row = await this.prisma.client.session.findUnique({ where: { id } });
    if (!row) {
      // upsert 刚建过，理论上不会走到这里；兜底返回空会话而不是抛错
      return {
        id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        material: { ...EMPTY_MATERIAL },
        summary: null,
        summaryUpTo: null,
        scenario: null,
        turns: [],
      };
    }
    return this.toSession(row, await this.loadTurns(id));
  }

  private async loadTurns(id: string): Promise<ChatTurn[]> {
    const messages = await this.prisma.client.message.findMany({
      where: { sessionId: id },
      orderBy: { createdAt: 'asc' },
    });
    return messages.map(toTurn);
  }

  private toSession(row: SessionRow, turns: ChatTurn[]): ChatSession {
    return {
      id: row.id,
      createdAt: row.createdAt.getTime(),
      updatedAt: row.lastActiveAt.getTime(),
      material: toMaterial(row),
      summary: row.summary,
      summaryUpTo: row.summaryUpTo,
      scenario: parseScenario(row.scenario),
      turns,
    };
  }
}
