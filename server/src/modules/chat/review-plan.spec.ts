import { describe, expect, it } from 'vitest';
import {
  applyToolResult,
  isToolAllowed,
  startReviewPlan,
  wantsReview,
  type ReviewPlan,
} from './review-plan.js';

/**
 * 复习编排状态机：阶段推进、合法动作、失败收尾都在这里钉死，
 * 不依赖真实模型；通用对话停在 idle，工具不被收紧。
 */
describe('wantsReview', () => {
  it('认出各语种的复习说法', () => {
    expect(wantsReview("Let's review the words I saved", 'en')).toBe(true);
    expect(wantsReview('単語を復習したい', 'ja')).toBe(true);
    expect(wantsReview('帮我复习一下生词', 'zh')).toBe(true);
    expect(wantsReview('복습하고 싶어요', 'ko')).toBe(true);
  });

  it('查词义、存词、闲聊不算复习意图', () => {
    expect(wantsReview('What does serendipity mean?', 'en')).toBe(false);
    expect(wantsReview('Please save this word for me', 'en')).toBe(false);
    expect(wantsReview('How was your weekend?', 'en')).toBe(false);
  });
});

describe('isToolAllowed', () => {
  it('idle 不收紧：通用对话所有工具都放行', () => {
    const idle: ReviewPlan = { phase: 'idle' };
    expect(isToolAllowed(idle, 'mark_reviewed')).toBe(true);
    expect(isToolAllowed(idle, 'list_vocab')).toBe(true);
  });

  it('fetch 阶段只能取词或查词，不能先回写', () => {
    const fetch = startReviewPlan();
    expect(isToolAllowed(fetch, 'list_vocab')).toBe(true);
    expect(isToolAllowed(fetch, 'lookup_word')).toBe(true);
    expect(isToolAllowed(fetch, 'mark_reviewed')).toBe(false);
  });

  it('drill 阶段允许回写，record 阶段只允许继续回写', () => {
    const drill: ReviewPlan = { phase: 'drill' };
    expect(isToolAllowed(drill, 'mark_reviewed')).toBe(true);
    expect(isToolAllowed(drill, 'list_vocab')).toBe(true);

    const record: ReviewPlan = { phase: 'record' };
    expect(isToolAllowed(record, 'mark_reviewed')).toBe(true);
    expect(isToolAllowed(record, 'list_vocab')).toBe(false);
    expect(isToolAllowed(record, 'lookup_word')).toBe(false);
  });

  it('done 阶段不再放任何工具', () => {
    const done: ReviewPlan = { phase: 'done' };
    expect(isToolAllowed(done, 'list_vocab')).toBe(false);
    expect(isToolAllowed(done, 'mark_reviewed')).toBe(false);
  });
});

describe('applyToolResult', () => {
  it('取词成功进入带练，空本或失败直接收尾', () => {
    expect(applyToolResult(startReviewPlan(), 'list_vocab', 'ok').phase).toBe('drill');
    expect(applyToolResult(startReviewPlan(), 'list_vocab', 'miss').phase).toBe('done');
    expect(applyToolResult(startReviewPlan(), 'list_vocab', 'error').phase).toBe('done');
  });

  it('回写成功进入收尾；回写失败退回带练', () => {
    const drill: ReviewPlan = { phase: 'drill' };
    expect(applyToolResult(drill, 'mark_reviewed', 'ok').phase).toBe('record');
    expect(applyToolResult(drill, 'mark_reviewed', 'miss').phase).toBe('drill');
  });

  it('查词不改变复习阶段', () => {
    const drill: ReviewPlan = { phase: 'drill' };
    expect(applyToolResult(drill, 'lookup_word', 'ok').phase).toBe('drill');
  });

  it('idle / done 不再被推进', () => {
    const idle: ReviewPlan = { phase: 'idle' };
    expect(applyToolResult(idle, 'list_vocab', 'ok').phase).toBe('idle');
    const done: ReviewPlan = { phase: 'done' };
    expect(applyToolResult(done, 'mark_reviewed', 'ok').phase).toBe('done');
  });
});
