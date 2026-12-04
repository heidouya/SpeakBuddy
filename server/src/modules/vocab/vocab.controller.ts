import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { VOCAB_STORE } from './vocab.tokens.js';
import type { VocabListResponse, VocabStore } from './vocab.types.js';

/** 一次最多给多少条：界面上是个抽屉，倒太多既慢也没人看 */
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
/** 会话 id 由前端生成，这里只做长度与字符兜底，挡掉明显的注入尝试 */
const MAX_SESSION_ID = 120;

/**
 * GET /api/vocab?sessionId=…
 *
 * 只读：给界面上的生词本抽屉用。写入口是 `save_vocab` 工具——
 * 让模型来决定「什么值得记」，比在界面上填个表单更符合这个产品的用法。
 *
 * 没有鉴权：会话 id 就是身份，和生词本本身的归属规则一致。
 */
@Controller('vocab')
export class VocabController {
  constructor(@Inject(VOCAB_STORE) private readonly store: VocabStore) {}

  @Get()
  async list(
    @Query('sessionId') sessionId?: string,
    @Query('limit') limit?: string,
  ): Promise<VocabListResponse> {
    const id = (sessionId ?? '').trim();
    if (!id) {
      throw new BadRequestException({
        message: '缺少 sessionId',
        code: 'vocab_session_required',
      });
    }
    if (id.length > MAX_SESSION_ID || !/^[\w.:-]+$/.test(id)) {
      throw new BadRequestException({
        message: 'sessionId 格式不对',
        code: 'vocab_session_invalid',
      });
    }

    const entries = await this.store.list(id, clampLimit(limit));
    return { storage: this.store.kind, count: entries.length, entries };
  }
}

function clampLimit(raw?: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    return DEFAULT_LIMIT;
  }
  return Math.min(MAX_LIMIT, Math.trunc(value));
}