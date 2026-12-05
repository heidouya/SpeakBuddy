import { BadRequestException, Body, Controller, Get, Headers, HttpException, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { ChatService, type SendMessageResult } from './chat.service.js';
import { ScenarioDto } from './dto/scenario.dto.js';
import { SendMessageDto } from './dto/send-message.dto.js';
import { TranslateDto } from './dto/translate.dto.js';
import { WrapupDto } from './dto/wrapup.dto.js';
import {
  LLM_KEY_HEADER,
  LLM_PROVIDER_HEADER,
  readLlmCredentials,
} from '../llm/llm.credentials.js';

/** 把异常整理成前端能区分处理的 { message, code } */
function toErrorPayload(error: unknown): { message: string; code?: string } {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'object' && response !== null) {
      const payload = response as { message?: string | string[]; code?: string };
      const message = Array.isArray(payload.message)
        ? payload.message.join('；')
        : payload.message;
      return { message: message ?? error.message, code: payload.code };
    }
  }
  return { message: error instanceof Error ? error.message : '大模型暂时不可用，请稍后再试' };
}

/** 实际路径：POST /api/chat/message、POST /api/chat/stream、POST /api/chat/translate */
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('message')
  @RateLimit()
  send(
    @Body() dto: SendMessageDto,
    @Headers(LLM_KEY_HEADER) rawKey?: string,
    @Headers(LLM_PROVIDER_HEADER) rawProvider?: string,
  ): Promise<SendMessageResult> {
    return this.chatService.sendMessage(dto, readLlmCredentials(rawKey, rawProvider));
  }

  /**
   * 流式回复。事件序列：session →（tool →）delta（多次）→ done，出错时以 error 收尾。
   *
   * `tool` 是模型这一轮调了什么（步骤序号、名字、结局、耗时，外加挑出来的短参数；
   * 不带整句与返回正文），前端用它排一条过程时间线，不用它拼回复。
   *
   * 用命名事件而不是单一 info 事件，前端按事件名分支处理即可，
   * 不用在每条消息里再判断一次类型。
   */
  @Post('stream')
  @RateLimit()
  async stream(
    @Body() dto: SendMessageDto,
    @Res() res: Response,
    @Headers(LLM_KEY_HEADER) rawKey?: string,
    @Headers(LLM_PROVIDER_HEADER) rawProvider?: string,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    // no-transform 是为了让中间的 nginx / CDN 不要攒够一个缓冲区再发
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // 客户端断开时中止上游请求，别让模型白生成
    const abort = new AbortController();
    let closed = false;
    res.on('close', () => {
      closed = true;
      abort.abort();
    });

    const write = (event: string, data: unknown): void => {
      if (closed) {
        return;
      }
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const credentials = readLlmCredentials(rawKey, rawProvider);

      for await (const chunk of this.chatService.streamMessage(dto, credentials, abort.signal)) {
        if (chunk.type === 'session') {
          write('session', { sessionId: chunk.sessionId });
        } else if (chunk.type === 'delta') {
          write('delta', { text: chunk.text });
        } else if (chunk.type === 'tool') {
          write('tool', {
            step: chunk.step,
            name: chunk.name,
            outcome: chunk.outcome,
            ms: chunk.ms,
            phase: chunk.phase,
            args: chunk.args,
          });
        } else {
          write('done', { reply: chunk.reply });
        }
      }
    } catch (error) {
      // 用户主动关页面导致的 abort 不该报错，那是预期行为
      if (!closed && !abort.signal.aborted) {
        write('error', toErrorPayload(error));
      }
    } finally {
      if (!closed) {
        res.end();
      }
    }
  }

  @Post('translate')
  @RateLimit()
  translate(
    @Body() dto: TranslateDto,
    @Headers(LLM_KEY_HEADER) rawKey?: string,
    @Headers(LLM_PROVIDER_HEADER) rawProvider?: string,
  ): Promise<{ translation: string }> {
    return this.chatService.translateReply(dto, readLlmCredentials(rawKey, rawProvider));
  }

  /** 开启或切换角色扮演情景；返回当前情景卡 */
  @Post('scenario')
  @RateLimit()
  scenario(@Body() dto: ScenarioDto): Promise<{ scenario: unknown }> {
    return this.chatService.startScenario(dto);
  }

  /** 给本轮练习出一段简短小结；不写回会话历史 */
  @Post('wrapup')
  @RateLimit()
  wrapup(
    @Body() dto: WrapupDto,
    @Headers(LLM_KEY_HEADER) rawKey?: string,
    @Headers(LLM_PROVIDER_HEADER) rawProvider?: string,
  ): Promise<{ summary: string }> {
    return this.chatService.wrapup(dto, readLlmCredentials(rawKey, rawProvider));
  }

  /** 读本轮练习的复盘报告：轮次、工具轨迹分布、不熟词条；只读 */
  @Get('report')
  report(@Query('sessionId') sessionId?: string) {
    const id = (sessionId ?? '').trim();
    if (!id) {
      throw new BadRequestException({ message: '缺少 sessionId', code: 'chat_session_required' });
    }
    if (id.length > 120 || !/^[\w.:-]+$/.test(id)) {
      throw new BadRequestException({ message: 'sessionId 格式不对', code: 'chat_session_invalid' });
    }
    return this.chatService.report(id);
  }
}