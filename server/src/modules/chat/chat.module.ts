import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module.js';
import { SessionModule } from '../session/session.module.js';
import { ToolsModule } from '../tools/tools.module.js';
import { VocabModule } from '../vocab/vocab.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

@Module({
  imports: [SessionModule, LlmModule, ToolsModule, VocabModule],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}