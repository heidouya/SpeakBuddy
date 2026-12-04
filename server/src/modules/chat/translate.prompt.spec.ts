import { describe, expect, it } from 'vitest';
import { buildTranslateMessages } from './translate.prompt.js';

describe('buildTranslateMessages', () => {
  it('系统提示要求译成简体中文，且不纠错不讲解', () => {
    const messages = buildTranslateMessages('Hi there!');
    const system = messages[0]?.content ?? '';

    expect(system).toContain('Simplified Chinese');
    expect(system).toContain('Do not correct the source grammar');
    expect(system).toContain('do not explain');
    expect(system).not.toContain('tip');
  });

  it('原文作为 user 消息原样传入', () => {
    const messages = buildTranslateMessages('What would you like to talk about today?', 'en');
    expect(messages[1]?.role).toBe('user');
    expect(messages[1]?.content).toBe('What would you like to talk about today?');
  });

  it('带源语言时在系统提示里标注，不传也能组装', () => {
    const withSource = buildTranslateMessages('こんにちは', 'ja');
    expect(withSource[0]?.content).toContain('The source text is in Japanese');

    const withoutSource = buildTranslateMessages('Hello');
    expect(withoutSource[0]?.content).not.toContain('The source text is in');
  });
});
