import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { SUPPORTED_LANGUAGES, type LanguageCode } from '../chat.prompt.js';

/** POST /api/chat/wrapup 的请求体：给本轮练习出一段简短小结 */
export class WrapupDto {
  @IsOptional()
  @IsString()
  @Length(1, 64, { message: 'sessionId 格式不正确' })
  sessionId?: string;

  @IsOptional()
  @IsIn(SUPPORTED_LANGUAGES, { message: '暂不支持该语种' })
  language?: LanguageCode;
}
