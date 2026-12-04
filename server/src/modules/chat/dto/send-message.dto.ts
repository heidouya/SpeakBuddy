import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { SUPPORTED_LANGUAGES, type LanguageCode } from '../chat.prompt.js';

/** POST /api/chat/message 的请求体 */
export class SendMessageDto {
  /** 会话 id，首次对话不传，后端会新建并返回 */
  @IsOptional()
  @IsString()
  @Length(1, 64, { message: 'sessionId 格式不正确' })
  sessionId?: string;

  /** 用户说的内容（ASR 识别文本或手动输入） */
  @IsString({ message: 'text 必须是字符串' })
  @Length(1, 2000, { message: '单次发言请控制在 1～2000 字符以内' })
  text!: string;

  /** 本次练习的目标语种，不传按英语处理 */
  @IsOptional()
  @IsIn(SUPPORTED_LANGUAGES, { message: '暂不支持该语种' })
  language?: LanguageCode;
}