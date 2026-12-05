import { buildCustomScenario, matchScenario } from './scenarios.data.js';

describe('情景卡片', () => {
  it('自由文本合成自定义卡：描述即背景，角色用中性占位，超长标题截断', () => {
    const long = 'I want to negotiate a rent discount with my landlord after a quiet winter month';
    const card = buildCustomScenario(long);
    expect(card.id).toBe('custom');
    expect(card.situation).toBe(long);
    expect(card.title.length).toBeLessThanOrEqual(41);
    expect(card.learnerRole).toBe('Learner');
    expect(card.buddyRole).toBe('Practice partner');
    expect(card.goal).toBeTruthy();
  });

  it('关键词命中内置卡，没命中退回日常闲聊卡', () => {
    expect(matchScenario('I have a job interview tomorrow').id).toBe('interview');
    expect(matchScenario('随便聊聊').id).toBe('smalltalk');
  });
});
