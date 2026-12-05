import { Injectable } from '@nestjs/common';
import { matchScenario } from './scenarios.data.js';
import type { AgentTool, ToolContext, ToolResult } from './tools.types.js';

/**
 * practice_scenario：取一张内置情景卡片，作为角色扮演练习的起点。
 *
 * 这是插件口上的示例工具：无状态、不碰存储，证明新工具只要实现
 * `AgentTool` 并登记进模块就能被模型调用。卡片是中性描述，
 * 落地对话时由模型把情景和角色翻成练习语种。
 */
@Injectable()
export class PracticeScenarioTool implements AgentTool {
  readonly definition = {
    type: 'function' as const,
    function: {
      name: 'practice_scenario',
      description:
        '取一张日常情景角色扮演卡片（场景、双方角色、小目标）。当学习者想模拟某个场景对话、或说“练个情景/角色扮演”时调用；可选 topic 填他提到的场景话题。',
      parameters: {
        type: 'object',
        properties: {
          topic: {
            type: 'string',
            description: '学习者提到的场景话题，如点咖啡、问路、面试；没有就留空',
          },
        },
        additionalProperties: false,
      },
    },
  };

  async execute(args: Record<string, unknown>, _context: ToolContext): Promise<ToolResult> {
    const topic = typeof args.topic === 'string' ? args.topic.trim() : '';
    const card = matchScenario(topic);

    return {
      outcome: 'ok',
      content: JSON.stringify({
        scenario: {
          id: card.id,
          title: card.title,
          situation: card.situation,
          learnerRole: card.learnerRole,
          buddyRole: card.buddyRole,
          goal: card.goal,
        },
      }),
    };
  }
}
