import { BadRequestException, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import { extname } from 'node:path';
import { detectTextLanguage } from '../../common/language-detect.js';
import { SessionService } from '../session/session.service.js';
import { DocxParser } from './parsers/docx.parser.js';
import { PdfParser } from './parsers/pdf.parser.js';
import { TextParser } from './parsers/text.parser.js';
import {
  MAX_MATERIAL_CHARS,
  SUPPORTED_EXTENSIONS,
  type DocumentParser,
  type ParsedMaterial,
  type SupportedExtension,
  type UploadMaterialResult,
} from './files.types.js';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);
  /** 解析器注册表：新增格式只要往这里加一个实现 */
  private readonly parsers: DocumentParser[] = [new TextParser(), new PdfParser(), new DocxParser()];

  constructor(private readonly sessions: SessionService) {}

  /**
   * 解析上传的文件并挂到会话上，返回可直接展示的材料信息。
   */
  async upload(
    file: Express.Multer.File | undefined,
    sessionId?: string,
  ): Promise<UploadMaterialResult> {
    if (!file) {
      throw new BadRequestException('请选择要上传的文件');
    }

    const parsed = await this.parse(file);
    const session = this.sessions.getOrCreate(sessionId);
    this.sessions.setMaterial(session.id, parsed.text);

    return { ...parsed, sessionId: session.id };
  }

  /** 清空材料，对话历史保留 */
  clear(sessionId: string): { sessionId: string } {
    const session = this.sessions.getOrCreate(sessionId);
    this.sessions.setMaterial(session.id, null);
    return { sessionId: session.id };
  }

  async parse(file: Express.Multer.File): Promise<ParsedMaterial> {
    const extension = extname(file.originalname).toLowerCase() as SupportedExtension;

    if (!SUPPORTED_EXTENSIONS.includes(extension)) {
      throw new BadRequestException(
        `仅支持 ${SUPPORTED_EXTENSIONS.join(' / ')} 格式的文件`,
      );
    }

    const parser = this.parsers.find((item) => item.extensions.includes(extension));
    if (!parser) {
      throw new BadRequestException(`暂时无法处理 ${extension} 文件`);
    }

    let raw: string;
    try {
      raw = await parser.extract(file.buffer, file.originalname);
    } catch (error) {
      this.logger.warn(
        `解析文件失败：${file.originalname} - ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new UnprocessableEntityException('文件解析失败，请确认文件没有加密或损坏');
    }

    const text = normalizeText(raw);
    if (!text) {
      throw new UnprocessableEntityException(
        '没有从文件里提取到文字，可能是扫描版 PDF 或空文档',
      );
    }

    const truncated = text.length > MAX_MATERIAL_CHARS;
    const clipped = truncated ? text.slice(0, MAX_MATERIAL_CHARS) : text;

    return {
      fileName: file.originalname,
      text: clipped,
      charCount: clipped.length,
      truncated,
      language: detectTextLanguage(clipped),
    };
  }
}

/** 统一换行、压缩多余空行，避免提示词里全是空白 */
function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}