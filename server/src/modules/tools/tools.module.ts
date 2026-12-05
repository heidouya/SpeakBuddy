import { Module } from '@nestjs/common';
import { MetricsModule } from '../metrics/metrics.module.js';
import { VocabModule } from '../vocab/vocab.module.js';
import { ListVocabTool } from './list-vocab.tool.js';
import { LookupWordTool } from './lookup-word.tool.js';
import { MarkReviewedTool } from './mark-reviewed.tool.js';
import { OnlineDictionaryTool } from './online-dictionary.tool.js';
import { PracticeScenarioTool } from './practice-scenario.tool.js';
import { SaveVocabTool } from './save-vocab.tool.js';
import { ToolsService } from './tools.service.js';
import { AGENT_TOOLS } from './tools.tokens.js';
import type { AgentTool } from './tools.types.js';

/**
 * 工具模块：对外只暴露 `ToolsService`（定义 + 执行 + 记账）。
 *
 * 新增工具两步：实现 `AgentTool`，在下面登记实例，并加进 `AGENT_TOOLS`
 * 工厂的注入与数组；注册表、执行兜底、记账都不用改。
 * 生词本的工具通过 `VOCAB_STORE` 拿存储，不直接碰 Prisma。
 */
@Module({
  imports: [MetricsModule, VocabModule],
  providers: [
    LookupWordTool,
    SaveVocabTool,
    ListVocabTool,
    MarkReviewedTool,
    PracticeScenarioTool,
    OnlineDictionaryTool,
    {
      provide: AGENT_TOOLS,
      useFactory: (
        lookup: LookupWordTool,
        save: SaveVocabTool,
        list: ListVocabTool,
        mark: MarkReviewedTool,
        scenario: PracticeScenarioTool,
        online: OnlineDictionaryTool,
      ): AgentTool[] => [lookup, save, list, mark, scenario, online],
      inject: [
        LookupWordTool,
        SaveVocabTool,
        ListVocabTool,
        MarkReviewedTool,
        PracticeScenarioTool,
        OnlineDictionaryTool,
      ],
    },
    ToolsService,
  ],
  exports: [ToolsService],
})
export class ToolsModule {}
