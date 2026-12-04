import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { VerifyKeyDto } from './dto/verify-key.dto.js';
import { LLM_PROVIDER } from './llm.tokens.js';
import { LLM_PROVIDER_IDS, LLM_PROVIDERS } from './llm.providers.js';
import type { LlmConfigResponse, LlmProvider, LlmVerifyResult } from './llm.types.js';

/** 实际路径：GET /api/llm/config、POST /api/llm/verify */
@Controller('llm')
export class LlmController {
  constructor(@Inject(LLM_PROVIDER) private readonly llm: LlmProvider) {}

  /**
   * 设置面板要用的公开信息：有哪些厂商可选、各自跑哪个模型、
   * 以及服务端自己有没有密钥（有的话访客不填也能用）。
   */
  @Get('config')
  getConfig(): LlmConfigResponse {
    return {
      serverKeyConfigured: this.llm.serverKeyConfigured,
      defaultProvider: this.llm.defaultProvider,
      providers: LLM_PROVIDER_IDS.map((id) => {
        const { baseUrl: _baseUrl, ...preset } = LLM_PROVIDERS[id];
        return preset;
      }),
    };
  }

  /** 「测试连接」：拿访客的密钥实际调一次，成功才让前端保存 */
  @Post('verify')
  @RateLimit()
  verify(@Body() dto: VerifyKeyDto): Promise<LlmVerifyResult> {
    return this.llm.verify({ provider: dto.provider, apiKey: dto.apiKey });
  }
}