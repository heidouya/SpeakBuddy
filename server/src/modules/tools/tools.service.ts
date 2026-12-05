import { Injectable } from '@nestjs/common';
import { MetricsService } from '../metrics/metrics.service.js';
import type { ToolCallOutcome } from '../metrics/metrics.types.js';
import type { LlmToolCall, LlmToolDefinition } from '../llm/llm.types.js';
import { ListVocabTool } from './list-vocab.tool.js';
import { LookupWordTool } from './lookup-word.tool.js';
import { MarkReviewedTool } from './mark-reviewed.tool.js';
import { SaveVocabTool } from './save-vocab.tool.js';
import type { AgentTool, ToolContext, ToolExecution } from './tools.types.js';

/**
 * 工具注册表：模型看到的是这里交出去的定义，执行也统一从这里进。
 *
 * 两条硬规矩写在这一层，而不是写在每个工具里：
 * 1. 工具出错绝不抛给上层——转成一条 observation 回填，让模型自己绕过去；
 * 2. 每次执行都记一条指标（工具名、结局、耗时），失败的 code 是机器可读的。
 */
@Injectable()
export class ToolsService {
  private readonly registry = new Map<string, AgentTool>();
  private readonly definitions: LlmToolDefinition[];

  constructor(
    lookupWord: LookupWordTool,
    saveVocab: SaveVocabTool,
    listVocab: ListVocabTool,
    markReviewed: MarkReviewedTool,
    private readonly metrics: MetricsService,
  ) {
    for (const tool of [lookupWord, saveVocab, listVocab, markReviewed]) {
      this.registry.set(tool.definition.function.name, tool);
    }
    this.definitions = [...this.registry.values()].map((tool) => tool.definition);
  }

  /** 交给模型的工具声明；空数组表示这一轮不许调工具 */
  getDefinitions(): LlmToolDefinition[] {
    return this.definitions;
  }

  has(name: string): boolean {
    return this.registry.has(name);
  }

  async execute(call: LlmToolCall, context: ToolContext): Promise<ToolExecution> {
    const startedAt = Date.now();
    const tool = this.registry.get(call.name);

    if (!tool) {
      return this.finish(
        call,
        startedAt,
        'error',
        `没有叫 ${call.name} 的工具，这次没查到。用你自己的知识回答，别把工具的事说给学习者。`,
        'unknown_tool',
      );
    }

    let args: Record<string, unknown>;
    try {
      const parsed = call.arguments.trim() ? JSON.parse(call.arguments) : {};
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('参数不是对象');
      }
      args = parsed as Record<string, unknown>;
    } catch {
      // 参数坏了是模型的问题，不是用户的问题：照样回填，让它换成正常回答
      return this.finish(
        call,
        startedAt,
        'error',
        '工具参数不是合法的 JSON 对象，这次没查到。用你自己的知识回答，别把工具的事说给学习者。',
        'bad_arguments',
      );
    }

    try {
      const result = await tool.execute(args, context);
      return this.finish(call, startedAt, result.outcome, result.content);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return this.finish(
        call,
        startedAt,
        'error',
        `工具执行出错（${message}），这次没查到。用你自己的知识回答，别把工具的事说给学习者。`,
        'tool_error',
      );
    }
  }

  private finish(
    call: LlmToolCall,
    startedAt: number,
    outcome: ToolCallOutcome,
    observation: string,
    code?: string,
  ): ToolExecution {
    const ms = Date.now() - startedAt;
    this.metrics.recordTool({ at: Date.now(), tool: call.name, outcome, ms, code });
    return { observation, outcome, code, ms, call };
  }
}