import { describe, expect, it } from 'vitest';
import { matchScenario, SCENARIO_CARDS } from './scenarios.data.js';
import { PracticeScenarioTool } from './practice-scenario.tool.js';
import type { ToolContext } from './tools.types.js';

const context: ToolContext = { language: 'en', sessionId: 's-1' };

describe('matchScenario', () => {
  it('按话题关键词命中对应卡片', () => {
    expect(matchScenario('I want to order coffee').id).toBe('cafe');
    expect(matchScenario('面试自我介绍').id).toBe('interview');
  });

  it('话题为空或没匹配上时退回日常闲聊卡片', () => {
    expect(matchScenario('').id).toBe(SCENARIO_CARDS.at(-1)!.id);
    expect(matchScenario('随便聊聊').id).toBe(SCENARIO_CARDS.at(-1)!.id);
  });
});

describe('PracticeScenarioTool', () => {
  it('执行后回填情景卡片，结局为 ok', async () => {
    const tool = new PracticeScenarioTool();
    const result = await tool.execute({ topic: '问路' }, context);

    expect(result.outcome).toBe('ok');
    const payload = JSON.parse(result.content) as {
      scenario: { id: string; situation: string; learnerRole: string; buddyRole: string; goal: string };
    };
    expect(payload.scenario.id).toBe('directions');
    expect(payload.scenario.learnerRole).toBeTruthy();
    expect(payload.scenario.buddyRole).toBeTruthy();
  });

  it('缺 topic 参数也能给默认卡片，不抛错', async () => {
    const tool = new PracticeScenarioTool();
    const result = await tool.execute({}, context);
    expect(result.outcome).toBe('ok');
    expect(result.content).toContain('scenario');
  });
});
