import { Body, Controller, Post } from '@nestjs/common';
import { ChatService, type SendMessageResult } from './chat.service.js';
import { SendMessageDto } from './dto/send-message.dto.js';

/** 实际路径：POST /api/chat/message */
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('message')
  send(@Body() dto: SendMessageDto): Promise<SendMessageResult> {
    return this.chatService.sendMessage(dto);
  }
}