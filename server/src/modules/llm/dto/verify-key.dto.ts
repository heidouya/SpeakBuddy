import { IsIn, IsString, Length } from 'class-validator';
import { LLM_PROVIDER_IDS, type LlmProviderId } from '../llm.providers.js';

/** POST /api/llm/verify 的请求体 */
export class VerifyKeyDto {
  /** 厂商 id，必须在服务端白名单里 */
  @IsIn(LLM_PROVIDER_IDS, { message: '不支持的模型厂商' })
  provider!: LlmProviderId;

  /** 访客粘贴的密钥，只用于这一次测试请求 */
  @IsString({ message: '密钥必须是字符串' })
  @Length(8, 200, { message: '密钥长度不对，请重新复制' })
  apiKey!: string;
}