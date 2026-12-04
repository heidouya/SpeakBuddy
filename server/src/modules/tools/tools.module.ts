import { Module } from '@nestjs/common';
import { MetricsModule } from '../metrics/metrics.module.js';
import { LookupWordTool } from './lookup-word.tool.js';
import { ToolsService } from './tools.service.js';

/**
 * 工具模块：对外只暴露 `ToolsService`（定义 + 执行 + 记账）。
 * 新增工具时在 ToolsService 的构造里加一行，其余层不用改。
 */
@Module({
  imports: [MetricsModule],
  providers: [LookupWordTool, ToolsService],
  exports: [ToolsService],
})
export class ToolsModule {}