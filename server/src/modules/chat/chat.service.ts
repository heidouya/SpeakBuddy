import { Inject, Injectable } from '@nestjs/common';
import { LLM_PROVIDER } from '../llm/llm.tokens.js';
import type { LlmCredentials, LlmProvider } from '../llm/llm.types.js';
import { SessionService } from '../session/session.service.js';
import type { ChatSession } from '../session/session.types.js';
import { buildChatMessages } from './chat.prompt.js';
import type { SendMessageDto } from './dto/send-message.dto.js';
import type { TranslateDto } from './dto/translate.dto.js';
import { buildTranslateMessages } from './translate.prompt.js';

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

  async sendMessage(
    dto: SendMessageDto,
    credentials?: LlmCredentials,
  ): Promise<SendMessageResult> {
    const session = this.sessions.getOrCreate(dto.sessionId);

    const messages = buildChatMessages({
      material: session.material,
      language: dto.language,
      history: session.turns,
      userText: dto.text,
    });

    // 先请求模型，成功后再写入历史：调用失败不会污染上下文
    const reply = await this.llm.chat(messages, undefined, credentials);

    this.sessions.appendTurn(session.id, 'user', dto.text);
    this.sessions.appendTurn(session.id, 'assistant', reply);

    return { sessionId: session.id, reply };
  }

  /** 直译一条 Buddy 回复成中文；不写会话历史，失败也不影响对话上下文 */
  async translateReply(
    dto: TranslateDto,
    credentials?: LlmCredentials,
  ): Promise<{ translation: string }> {
    const messages = buildTranslateMessages(dto.text, dto.language);
    const translation = await this.llm.chat(messages, { temperature: 0.2 }, credentials);
    return { translation };
  }

  /** 供后续「重新开始练习」使用，当前前端还没调用 */
  resetSession(id: string): ChatSession {
    return this.sessions.resetTurns(id);
  }
}