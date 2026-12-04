import { extractText } from 'unpdf';
import type { DocumentParser, SupportedExtension } from '../files.types.js';

/**
 * PDF：用 unpdf（内部是 PDF.js 的 serverless 构建，无原生依赖，ESM 友好）。
 * 扫描版 PDF 没有文字层，提取结果会是空串，由上层提示「可能是扫描件」。
 */
export class PdfParser implements DocumentParser {
  readonly extensions: readonly SupportedExtension[] = ['.pdf'];

  async extract(buffer: Buffer): Promise<string> {
    const data = new Uint8Array(buffer);
    const { text } = await extractText(data, { mergePages: true });
    return text;
  }
}