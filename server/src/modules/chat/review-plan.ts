import type { LanguageCode } from './chat.prompt.js';

/**
 * 复习链的轻量编排状态机。
 *
 * 只服务「复习生词」这一条短链：取词 → 带练 → 回写 → 收尾。
 * 通用闲聊、查词、存词仍然走原来的自由 loop，不进这个状态机。
 *
 * 刻意不做通用 planner：现阶段只有这一条多步链，先把阶段、合法动作、
 * 失败跳过这几件事写成可离线断言的纯函数；以后真有第二条工作流再抽象。
 */
export type ReviewPhase = 'idle' | 'fetch' | 'drill' | 'record' | 'done';

export interface ReviewPlan {
  phase: ReviewPhase;
}

/** 各阶段允许交给模型 / 允许执行的工具；idle 不收紧，done 不再给工具 */
const PHASE_TOOLS: Partial<Record<Exclude<ReviewPhase, 'idle' | 'done'>, string[]>> = {
  fetch: ['list_vocab', 'lookup_word'],
  drill: ['list_vocab', 'lookup_word', 'mark_reviewed'],
  record: ['mark_reviewed'],
};

/** 复习意图关键词：按语种给一组粗匹配，只用来决定「要不要进复习链」 */
const REVIEW_KEYWORDS: Record<LanguageCode, string[]> = {
  en: ['review', 'practise', 'practice', 'go over', 'saved words', 'my vocabulary', 'what did i save'],
  ja: ['復習', '復習したい', '単語', '覚えた'],
  zh: ['复习', '温习', '生词', '记过的词', '存过的词'],
  ko: ['복습', '단어', '저장한'],
  fr: ['réviser', 'révision', 'mes mots', 'vocabulaire'],
  de: ['wiederholen', 'vokabeln', 'meine wörter'],
};

/** 学习者这句话是不是在要求复习；查词义、存词不算复习意图 */
export function wantsReview(text: string, language: LanguageCode): boolean {
  const haystack = text.trim().toLowerCase();
  if (!haystack) {
    return false;
  }
  return REVIEW_KEYWORDS[language].some((keyword) => haystack.includes(keyword.toLowerCase()));
}

/** 进入复习链：第一步是取词 */
export function startReviewPlan(): ReviewPlan {
  return { phase: 'fetch' };
}

/** 当前阶段这个工具能不能执行；idle 不收紧，done 一律不放行 */
export function isToolAllowed(plan: ReviewPlan, toolName: string): boolean {
  if (plan.phase === 'idle' || plan.phase === 'done') {
    return plan.phase === 'idle';
  }
  return (PHASE_TOOLS[plan.phase] ?? []).includes(toolName);
}

/**
 * 观察一次工具调用的结局，推进阶段。
 * 纯函数：不改入参，返回新 plan；工具失败 / 空本就提前收尾，不硬走后面的步骤。
 */
export function applyToolResult(
  plan: ReviewPlan,
  toolName: string,
  outcome: 'ok' | 'miss' | 'error',
): ReviewPlan {
  if (plan.phase === 'idle' || plan.phase === 'done') {
    return plan;
  }

  if (toolName === 'list_vocab') {
    // 空本或取词失败：没有可练的词，直接收尾，别让模型假装在复习
    return outcome === 'ok' ? { phase: 'drill' } : { phase: 'done' };
  }

  if (toolName === 'mark_reviewed') {
    // 回写完成就是链的最后一步，下一步模型该收尾回答，不再开新的生词动作
    return outcome === 'ok' ? { phase: 'record' } : { phase: 'drill' };
  }

  // lookup_word / save_vocab 不改变复习阶段
  return plan;
}
