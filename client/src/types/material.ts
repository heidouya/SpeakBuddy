/** 与后端 modules/files 返回结构保持一致 */

/** 后端识别出的材料语种：拉丁字母语言无法区分英法德，统一记为 latin */
export type MaterialLanguage = 'zh' | 'ja' | 'ko' | 'latin' | 'unknown'

export const MATERIAL_LANGUAGE_LABEL: Record<MaterialLanguage, string> = {
  zh: '中文',
  ja: '日语',
  ko: '韩语',
  latin: '拉丁字母语言',
  unknown: '未知语种',
}

export interface UploadMaterialResult {
  sessionId: string
  fileName: string
  text: string
  charCount: number
  /** 是否因过长被截断 */
  truncated: boolean
  /** 识别出的材料语种 */
  language: MaterialLanguage
}

/** 前端展示材料用的结构，去掉 sessionId 这类会话字段 */
export type MaterialState = Omit<UploadMaterialResult, 'sessionId'>

/**
 * 材料语种与练习语种是否属于跨语言体系。
 * 拉丁字母材料无法区分英法德，只有配中日韩练习时才判定为不一致，
 * 避免把英文材料配英语练习误报成「语言不同」。
 */
export function isMaterialLanguageMismatch(
  materialLanguage: MaterialLanguage,
  practiceLanguage: string,
): boolean {
  if (materialLanguage === 'unknown') {
    return false
  }
  if (materialLanguage === 'latin') {
    return practiceLanguage === 'zh' || practiceLanguage === 'ja' || practiceLanguage === 'ko'
  }
  return materialLanguage !== practiceLanguage
}

/** 允许上传的扩展名，与后端保持一致，前端先拦一遍省一次请求 */
export const ALLOWED_EXTENSIONS = ['.txt', '.pdf', '.docx'] as const

/** 5MB，与后端 MAX_FILE_SIZE 对应 */
export const MAX_UPLOAD_SIZE = 5 * 1024 * 1024