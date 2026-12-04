import { describe, expect, it } from 'vitest';
import { buildChatMessages, buildSystemPrompt } from './chat.prompt.js';

const CHINESE_MATERIAL = '咖啡店点单：顾客想要一杯拿铁，店员问是否要加燕麦奶。';
const ENGLISH_MATERIAL = 'Coffee shop lesson: ordering a latte with oat milk.';

describe('buildSystemPrompt', () => {
  it('没有材料时只有基础规则', () => {
    const prompt = buildSystemPrompt(null, 'en');
    expect(prompt).toContain('English speaking partner');
    expect(prompt).not.toContain('Learning material');
  });

  it('没有材料时也要求先给目标语表达再回声原句', () => {
    const prompt = buildSystemPrompt(null, 'ja');
    expect(prompt).toContain('give the Japanese expression first');
    expect(prompt).toContain('echoing the learner');
  });

  it('回声原句限定长度与位置，不放开整句换语种', () => {
    const prompt = buildSystemPrompt(null, 'en');
    expect(prompt).toContain('a few words');
    expect(prompt).toContain('punctuation dropped');
    expect(prompt).toContain('never a whole sentence');
    expect(prompt).toContain('at the end of its sentence, never in the middle');
    expect(prompt).not.toContain('Always reply in English only');
  });

  it('回复结构写明顺序：回答 → 一条提示 → 一个追问', () => {
    const prompt = buildSystemPrompt(null, 'en');
    expect(prompt).toContain('answer, then at most one short gentle tip, then exactly one short follow-up question');
  });

  it('法语把 tu 约束写死，并在末尾用目标语言再提一次', () => {
    const prompt = buildSystemPrompt(null, 'fr');
    expect(prompt).toContain('Never use vous');
    expect(prompt).toContain('several times in a row');
    expect(prompt.trimEnd().endsWith('N\'écris jamais « vous ».')).toBe(true);
  });

  it('德语同样收硬 du，并在末尾提醒', () => {
    const prompt = buildSystemPrompt(null, 'de');
    expect(prompt).toContain('Never use Sie');
    expect(prompt.trimEnd().endsWith('Verwende niemals „Sie“.')).toBe(true);
  });

  it('没有人称问题的语种不追加目标语言提醒', () => {
    for (const code of ['en', 'ja', 'zh', 'ko'] as const) {
      const prompt = buildSystemPrompt(null, code);
      // 最后一段就是规则列表，后面不再追加任何提醒
      expect(prompt.split('\n\n').at(-1)?.startsWith('Rules:')).toBe(true);
      expect(prompt).not.toMatch(/Rappel|Erinnerung/);
    }
  });

  it('追问约束放在规则列表最后，且点明回答里不许提问', () => {
    const prompt = buildSystemPrompt(null, 'en');
    const lastRule = prompt.split('\n').filter((line) => /^\d+\. /.test(line)).at(-1) ?? '';
    expect(lastRule).toContain('Ask exactly one question');
    expect(lastRule).toContain('Nothing comes after the closing question');
    expect(prompt).toContain('The answer and the tip are statements');
  });

  it('材料与练习语种一致时不追加跨语言规则', () => {
    const prompt = buildSystemPrompt(ENGLISH_MATERIAL, 'en');
    expect(prompt).toContain('written in a Latin-script language');
    expect(prompt).not.toContain('not the practice language');
  });

  it('中文材料配日语练习时追加跨语言规则', () => {
    const prompt = buildSystemPrompt(CHINESE_MATERIAL, 'ja');
    expect(prompt).toContain('written in Chinese');
    expect(prompt).toContain('not the practice language');
    expect(prompt).toContain('Keep every reply in Japanese');
  });

  it('英文材料配中文练习时追加跨语言规则', () => {
    const prompt = buildSystemPrompt(ENGLISH_MATERIAL, 'zh');
    expect(prompt).toContain('not the practice language');
    expect(prompt).toContain('Keep every reply in Mandarin Chinese');
  });

  it('跨语言规则不再重复「先给表达再说原句」，只讲材料怎么用', () => {
    const prompt = buildSystemPrompt(CHINESE_MATERIAL, 'ja');
    expect(prompt).toContain('never paste or read material text');
    expect(prompt.match(/give the Japanese version first/g) ?? []).toHaveLength(0);
  });

  it('超长材料会截断并标记', () => {
    const longMaterial = 'a'.repeat(5000);
    const prompt = buildSystemPrompt(longMaterial, 'en');
    expect(prompt).toContain('...(truncated)');
  });
});

describe('buildChatMessages', () => {
  it('system 在最前，历史和本轮问题依次跟上', () => {
    const messages = buildChatMessages({
      material: null,
      language: 'en',
      history: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi!' },
      ],
      userText: 'How are you?',
    });

    expect(messages[0]?.role).toBe('system');
    expect(messages).toHaveLength(4);
    expect(messages[3]?.content).toBe('How are you?');
  });

  it('有摘要时在主 system 之后插一条摘要 system 消息', () => {
    const messages = buildChatMessages({
      material: null,
      language: 'en',
      history: [{ role: 'user', content: 'Hello' }],
      summary: 'Learner is named Lin and likes coffee.',
      userText: 'How are you?',
    });

    expect(messages[1]?.role).toBe('system');
    expect(messages[1]?.content).toContain('Earlier conversation summary');
    expect(messages[1]?.content).toContain('Lin');
    expect(messages[2]?.content).toBe('Hello');
  });

  it('摘要为 null 或空串时不插摘要消息', () => {
    const withoutSummary = buildChatMessages({
      material: null,
      language: 'en',
      history: [{ role: 'user', content: 'Hello' }],
      summary: null,
      userText: 'How are you?',
    });
    expect(withoutSummary[1]?.content).toBe('Hello');

    const emptySummary = buildChatMessages({
      material: null,
      language: 'en',
      history: [{ role: 'user', content: 'Hello' }],
      summary: '   ',
      userText: 'How are you?',
    });
    expect(emptySummary[1]?.content).toBe('Hello');
  });
});