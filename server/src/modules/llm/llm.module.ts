import { Module } from '@nestjs/common';
import { MetricsModule } from '../metrics/metrics.module.js';
import { LlmController } from './llm.controller.js';
import { LlmService } from './llm.service.js';
import { LLM_PROVIDER } from './llm.tokens.js';

@Module({
  imports: [MetricsModule],
  controllers: [LlmController],
  providers: [LlmService, { provide: LLM_PROVIDER, useExisting: LlmService }],
  exports: [LLM_PROVIDER],
})
export class LlmModule {}

export { LLM_PROVIDER };