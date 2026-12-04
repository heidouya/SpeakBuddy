/** 与后端 modules/files 返回结构保持一致 */
export interface UploadMaterialResult {
  sessionId: string
  fileName: string
  text: string
  charCount: number
  /** 是否因过长被截断 */
  truncated: boolean
}

/** 前端展示材料用的结构，去掉 sessionId 这类会话字段 */
export type MaterialState = Omit<UploadMaterialResult, 'sessionId'>

/** 允许上传的扩展名，与后端保持一致，前端先拦一遍省一次请求 */
export const ALLOWED_EXTENSIONS = ['.txt', '.pdf', '.docx'] as const

/** 5MB，与后端 MAX_FILE_SIZE 对应 */
export const MAX_UPLOAD_SIZE = 5 * 1024 * 1024