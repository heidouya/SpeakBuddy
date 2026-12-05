import type { ChatSession } from '../session/session.types.js';
import type { StoredToolStep } from './trace.js';

/** 一次复盘报告里的工具调用汇总 */
export interface ReportTools {
  total: number;
  byTool: Record<string, number>;
  byOutcome: Record<string, number>;
}

export interface PracticeReport {
  sessionId: string;
  turns: { user: number; assistant: number; total: number };
  scenario: { title: string } | null;
  tools: ReportTools;
  /** 本会话最不熟的几条存词 */
  weakWords: string[];
}

/**
 * 从会话历史与落库的工具轨迹汇总一份复盘报告。
 *
 * 纯函数：只读会话与轨迹，不碰存储与模型；轮次、工具分布、弱点词都在这里算，
 * 方便离线断言。小结文本不在这一层——它是一次独立的模型生成结果。
 */
export function buildReport(session: ChatSession, weakWords: string[]): PracticeReport {
  const toolCalls: StoredToolStep[] = session.turns.flatMap(
    (turn) => turn.toolCalls ?? [],
  );

  const byTool: Record<string, number> = {};
  const byOutcome: Record<string, number> = {};
  for (const call of toolCalls) {
    byTool[call.name] = (byTool[call.name] ?? 0) + 1;
    byOutcome[call.outcome] = (byOutcome[call.outcome] ?? 0) + 1;
  }

  const user = session.turns.filter((turn) => turn.role === 'user').length;
  const assistant = session.turns.filter((turn) => turn.role === 'assistant').length;

  return {
    sessionId: session.id,
    turns: { user, assistant, total: session.turns.length },
    scenario: session.scenario ? { title: session.scenario.title } : null,
    tools: { total: toolCalls.length, byTool, byOutcome },
    weakWords,
  };
}
