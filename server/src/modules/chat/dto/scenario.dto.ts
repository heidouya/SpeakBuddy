import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';

/** POST /api/chat/scenario 的请求体：开启（或切换）一个角色扮演情景 */
export class ScenarioDto {
  @IsOptional()
  @IsString()
  @Length(1, 64, { message: 'sessionId 格式不正确' })
  sessionId?: string;

  /** 学习者提到的场景话题，用于挑卡片；留空给默认日常情景 */
  @IsOptional()
  @IsString()
  @Length(0, 200, { message: '话题请控制在 200 字符以内' })
  topic?: string;

  /** 学习者自己写的自由文本情景；非空时优先于 topic 关键词匹配，合成自定义卡 */
  @IsOptional()
  @IsString()
  @Length(0, 200, { message: '情景描述请控制在 200 字符以内' })
  custom?: string;

  /** 为 true 时清空当前情景，回到自由对话 */
  @IsOptional()
  @IsBoolean()
  free?: boolean;
}
