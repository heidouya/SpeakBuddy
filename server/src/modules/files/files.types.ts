import type { DetectedLanguage } from '../../common/language-detect.js';

/** 允许上传的扩展名 */
export const SUPPORTED_EXTENSIONS = ['.txt', '.pdf', '.docx'] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

/** 单文件大小上限 5MB，最小版够用，也避免解析撑爆内存 */
export const MAX_FILE_SIZE = 5 * 1024 * 1024;

/** 单份材料最多保留的字符数，超出截断（提示词侧还会再截一次） */
export const MAX_MATERIAL_CHARS = 20000;

/** 一种文档格式的解析器，新增格式时实现这个接口并注册即可 */
export interface DocumentParser {
  readonly extensions: readonly SupportedExtension[];
  /** 从二进制内容里提取纯文本，失败时抛错由上层转成 HTTP 异常 */
  extract(buffer: Buffer, fileName: string): Promise<string>;
}

export interface ParsedMaterial {
  fileName: string;
  text: string;
  charCount: number;
  /** 是否因为超长被截断 */
  truncated: boolean;
  /** 识别出的材料语种，用于判断与练习语种是否一致 */
  language: DetectedLanguage;
}

export interface UploadMaterialResult extends ParsedMaterial {
  /** 材料所属会话，前端要拿它继续对话 */
  sessionId: string;
}

/** GET /api/files/material/:sessionId 读回的材料视图；没材料时为 null */
export interface MaterialView {
  fileName: string;
  kind: string;
  text: string;
  uploadedAt: number;
}

export interface MaterialResponse {
  sessionId: string;
  material: MaterialView | null;
}