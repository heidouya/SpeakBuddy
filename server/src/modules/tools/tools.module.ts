import { Module } from '@nestjs/common';
import { MetricsModule } from '../metrics/metrics.module.js';
import { VocabModule } from '../vocab/vocab.module.js';
import { ListVocabTool } from './list-vocab.tool.js';
import { LookupWordTool } from './lookup-word.tool.js';
import { MarkReviewedTool } from './mark-reviewed.tool.js';
import { SaveVocabTool } from './save-vocab.tool.js';
import { ToolsService } from './tools.service.js';

/**
 * 工具模块：对外只暴露 `ToolsService`（定义 + 执行 + 记账）。
 * 新增工具时在 ToolsService 的构造里加一行，其余层不用改。
 * 生词本的两个工具通过 `VOCAB_STORE` 拿存储，不直接碰 Prisma。
 */
@Module({
  imports: [MetricsModule, VocabModule],
  providers: [LookupWordTool, SaveVocabTool, ListVocabTool, MarkReviewedTool, ToolsService],
  exports: [ToolsService],
})
export class ToolsModule {}