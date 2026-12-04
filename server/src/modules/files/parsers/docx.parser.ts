import mammoth from 'mammoth';
import type { DocumentParser, SupportedExtension } from '../files.types.js';

/** Word（.docx）：mammoth 只取正文文字，保留段落换行，丢弃样式与图片 */
export class DocxParser implements DocumentParser {
  readonly extensions: readonly SupportedExtension[] = ['.docx'];

  async extract(buffer: Buffer): Promise<string> {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }
}