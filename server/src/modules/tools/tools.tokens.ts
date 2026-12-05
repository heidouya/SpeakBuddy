import type { AgentTool } from './tools.types.js';

/**
 * 所有可被模型调用的工具，按数组形式注入注册表。
 *
 * 新增工具只要实现 `AgentTool`、在模块里登记一行 provider，
 * `ToolsService` 不感知具体有哪些工具——这层数组注入就是插件口。
 */
export const AGENT_TOOLS = Symbol('AGENT_TOOLS');

export type AgentToolList = AgentTool[];
