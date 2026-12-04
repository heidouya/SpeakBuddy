import { IsOptional, IsString, Length } from 'class-validator';

/** 上传接口除文件外的表单字段 */
export class UploadFileDto {
  /** 已有会话 id；不传会新建一个并把材料挂上去 */
  @IsOptional()
  @IsString()
  @Length(1, 64, { message: 'sessionId 格式不正确' })
  sessionId?: string;
}