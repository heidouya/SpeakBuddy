import type { DocumentParser, SupportedExtension } from '../files.types.js';

/** 纯文本：按 UTF-8 读取，顺手去掉 BOM */
export class TextParser implements DocumentParser {
  readonly extensions: readonly SupportedExtension[] = ['.txt'];

  extract(buffer: Buffer): Promise<string> {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    return Promise.resolve(text);
  }
}