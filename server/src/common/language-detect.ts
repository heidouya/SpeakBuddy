/**
 * 轻量文本语种识别。
 *
 * 目的不是做精确语种检测，而是给提示词和界面一个足够可靠的信号：
 * 材料是中文 / 日语 / 韩语 / 拉丁字母语言，还是无法判断。
 * 规则只看字符分布，不引入任何词典或第三方服务。
 */

export type DetectedLanguage = 'zh' | 'ja' | 'ko' | 'latin' | 'unknown';

/** 只扫描前面一段，材料可能有几万字，识别语种不需要全文 */
const SAMPLE_CHARS = 4000;

/** 识别结果的中文名，用于界面文案 */
export const DETECTED_LANGUAGE_LABEL: Record<DetectedLanguage, string> = {
  zh: '中文',
  ja: '日语',
  ko: '韩语',
  latin: '拉丁字母语言',
  unknown: '未知',
};

/** 识别结果的英文名，用于提示词，避免模型把中文标签当成材料内容的一部分 */
export const DETECTED_LANGUAGE_PROMPT_LABEL: Record<DetectedLanguage, string> = {
  zh: 'Chinese',
  ja: 'Japanese',
  ko: 'Korean',
  latin: 'a Latin-script language',
  unknown: 'an unknown language',
};

function isHangul(code: number): boolean {
  // 韩文音节 + 字母 + 兼容字母
  return (
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x3130 && code <= 0x318f)
  );
}

function isKana(code: number): boolean {
  // 平假名 + 片假名 + 半角片假名
  return (
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0x31f0 && code <= 0x31ff) ||
    (code >= 0xff66 && code <= 0xff9f)
  );
}

function isHan(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff)
  );
}

function isLatinLetter(code: number): boolean {
  // 拉丁字母及其带音标扩展（法德等语言的 é ü ß 都覆盖到）
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    (code >= 0x00c0 && code <= 0x024f)
  );
}

export function detectTextLanguage(text: string): DetectedLanguage {
  const sample = text.slice(0, SAMPLE_CHARS);

  let hangul = 0;
  let kana = 0;
  let han = 0;
  let latin = 0;

  for (const char of sample) {
    const code = char.codePointAt(0) ?? 0;
    if (isHangul(code)) {
      hangul += 1;
    } else if (isKana(code)) {
      kana += 1;
    } else if (isHan(code)) {
      han += 1;
    } else if (isLatinLetter(code)) {
      latin += 1;
    }
  }

  const total = hangul + kana + han + latin;
  if (total === 0) {
    return 'unknown';
  }

  // 韩文有独一无二的谚文字母，占比明显就能判定
  if (hangul / total >= 0.15) {
    return 'ko';
  }

  // 假名是日语独有的：只要有假名，就一定是日语，而不是中文
  if (kana > 0 && kana / (kana + han) >= 0.05) {
    return 'ja';
  }

  if (han > latin) {
    return 'zh';
  }

  if (latin > 0) {
    return 'latin';
  }

  return 'unknown';
}