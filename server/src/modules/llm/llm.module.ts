import { Module } from '@nestjs/common';
import { LlmService } from './llm.service.js';

/** 注入令牌，业务层依赖接口而不是具体实现，方便后续换厂商 */
export const LLM_PROVIDER = 'LLM_PROVIDER';

@Module({
  providers: [LlmService, { provide: LLM_PROVIDER, useExisting: LlmService }],
  exports: [LLM_PROVIDER],
})
export class LlmModule {}