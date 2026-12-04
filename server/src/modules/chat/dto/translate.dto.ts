import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { SUPPORTED_LANGUAGES, type LanguageCode } from '../chat.prompt.js';

/** POST /api/chat/translate 的请求体 */
export class TranslateDto {
  /** 待翻译的 Buddy 回复原文 */
  @IsString({ message: 'text 必须是字符串' })
  @Length(1, 2000, { message: '待翻译内容请控制在 1～2000 字符以内' })
  text!: string;

  /** 原文所属练习语种，用于给模型提示源语言，不传也能译 */
  @IsOptional()
  @IsIn(SUPPORTED_LANGUAGES, { message: '暂不支持该语种' })
  language?: LanguageCode;
}
