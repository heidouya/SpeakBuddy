import { Body, Controller, Headers, Post } from '@nestjs/common';
import { ChatService, type SendMessageResult } from './chat.service.js';
import { SendMessageDto } from './dto/send-message.dto.js';
import { TranslateDto } from './dto/translate.dto.js';
import {
  LLM_KEY_HEADER,
  LLM_PROVIDER_HEADER,
  readLlmCredentials,
} from '../llm/llm.credentials.js';

/** 实际路径：POST /api/chat/message、POST /api/chat/translate */
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('message')
  send(
    @Body() dto: SendMessageDto,
    @Headers(LLM_KEY_HEADER) rawKey?: string,
    @Headers(LLM_PROVIDER_HEADER) rawProvider?: string,
  ): Promise<SendMessageResult> {
    return this.chatService.sendMessage(dto, readLlmCredentials(rawKey, rawProvider));
  }

  @Post('translate')
  translate(
    @Body() dto: TranslateDto,
    @Headers(LLM_KEY_HEADER) rawKey?: string,
    @Headers(LLM_PROVIDER_HEADER) rawProvider?: string,
  ): Promise<{ translation: string }> {
    return this.chatService.translateReply(dto, readLlmCredentials(rawKey, rawProvider));
  }
}