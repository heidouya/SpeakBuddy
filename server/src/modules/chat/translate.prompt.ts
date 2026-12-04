import type { LlmMessage } from '../llm/llm.types.js';
import type { LanguageCode } from './chat.prompt.js';

const SOURCE_LABEL: Record<LanguageCode, string> = {
  en: 'English',
  ja: 'Japanese',
  zh: 'Chinese',
  ko: 'Korean',
  fr: 'French',
  de: 'German',
};

/**
 * 翻译请求的提示词。
 * 只做直译：不纠错、不讲解、不补充备选说法，输出纯译文。
 */
export function buildTranslateMessages(text: string, source?: LanguageCode): LlmMessage[] {
  const sourceHint = source ? ` The source text is in ${SOURCE_LABEL[source]}.` : '';

  return [
    {
      role: 'system',
      content: `You are a translation engine. Translate the user text into Simplified Chinese (Mandarin).
Rules:
- Translate faithfully and literally; keep the original meaning and tone.
- Do not correct the source grammar, do not explain, do not add notes or alternatives.
- Output only the Chinese translation: no original text, no quotes, no markdown.${sourceHint}`,
    },
    { role: 'user', content: text },
  ];
}
