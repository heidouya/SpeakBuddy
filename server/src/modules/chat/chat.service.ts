import { Inject, Injectable } from '@nestjs/common';
import { LLM_PROVIDER } from '../llm/llm.module.js';
import type { LlmProvider } from '../llm/llm.types.js';
import { SessionService } from '../session/session.service.js';
import type { ChatSession } from '../session/session.types.js';
import { buildChatMessages } from './chat.prompt.js';
import type { SendMessageDto } from './dto/send-message.dto.js';

export interface SendMessageResult {
  sessionId: string;
  reply: string;
}

@Injectable()
export class ChatService {
  constructor(
    private readonly sessions: SessionService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
  ) {}

  async sendMessage(dto: SendMessageDto): Promise<SendMessageResult> {
    const session = this.sessions.getOrCreate(dto.sessionId);

    const messages = buildChatMessages({
      material: session.material,
      language: dto.language,
      history: session.turns,
      userText: dto.text,
    });

    // 先请求模型，成功后再写入历史：调用失败不会污染上下文
    const reply = await this.llm.chat(messages);

    this.sessions.appendTurn(session.id, 'user', dto.text);
    this.sessions.appendTurn(session.id, 'assistant', reply);

    return { sessionId: session.id, reply };
  }

  /** 供后续「重新开始练习」使用，当前前端还没调用 */
  resetSession(id: string): ChatSession {
    return this.sessions.resetTurns(id);
  }
}