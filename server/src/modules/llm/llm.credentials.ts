import { BadRequestException } from '@nestjs/common';
import { DEFAULT_PROVIDER_ID, isLlmProviderId } from './llm.providers.js';
import type { LlmCredentials } from './llm.types.js';

/** 浏览器把自带密钥放在这两个请求头里，只随单次请求过来 */
export const LLM_KEY_HEADER = 'x-llm-key';
export const LLM_PROVIDER_HEADER = 'x-llm-provider';

/**
 * 把请求头里的原始字符串整理成凭据。
 * 没带密钥返回 undefined，表示「用服务端自己的配置」。
 */
export function readLlmCredentials(
  rawKey?: string,
  rawProvider?: string,
): LlmCredentials | undefined {
  const apiKey = rawKey?.trim();
  if (!apiKey) {
    return undefined;
  }

  // 没写厂商就按默认厂商理解，方便 curl 调试时只传一个头
  const provider = (rawProvider?.trim() || DEFAULT_PROVIDER_ID).toLowerCase();
  if (!isLlmProviderId(provider)) {
    throw new BadRequestException({
      message: '不支持的模型厂商，请刷新页面后重试',
      code: 'llm_provider_invalid',
    });
  }

  return { provider, apiKey };
}