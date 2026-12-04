import { llmRequestHeaders } from './llm-key.store'

/**
 * 极简 HTTP 封装。
 * 现阶段只做三件事：统一前缀、统一 JSON、统一错误。
 * 后续换成 axios 或加拦截器时，只需要改这一个文件。
 */

const API_PREFIX = '/api'

export class ApiError extends Error {
  /** HTTP 状态码，网络错误时为 0 */
  readonly status: number
  /** 后端给的机器可读错误码，例如 llm_key_invalid，用来决定要不要弹设置面板 */
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** 普通对象按 JSON 发送；FormData 原样发送（浏览器自动带 boundary） */
  body?: unknown
  signal?: AbortSignal
}

interface ErrorPayload {
  message: string
  code?: string
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  const payload = body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body)

  // 访客自带的大模型密钥放在请求头里，随每次请求带过去；没有就什么都不加
  const headers: Record<string, string> = { ...llmRequestHeaders() }
  if (payload !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json'
  }

  let response: Response
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body: payload,
      signal,
    })
  } catch (error) {
    // fetch 只有网络层失败才会 reject，业务错误都在 response.ok 里判断
    const message = error instanceof Error ? error.message : ''
    throw new ApiError(message || '网络请求失败', 0, 'network_error')
  }

  if (!response.ok) {
    const { message, code } = await readApiError(response)
    throw new ApiError(message, response.status, code)
  }

  return (await response.json()) as T
}

/**
 * NestJS 的错误响应形如 { message: string | string[], code?: string }，
 * 这里取出来直接展示，避免前端只能看到「请求失败（500）」这种无用信息。
 *
 * 对流式请求同样适用：SSE 端点出错时是普通的 JSON 错误响应，没开始就失败。
 */
export async function readApiError(response: Response): Promise<ErrorPayload> {
  const fallback = `请求失败（${response.status}）`
  try {
    const data = (await response.json()) as { message?: string | string[]; code?: string }
    const raw = Array.isArray(data.message) ? data.message.join('；') : data.message
    return {
      message: raw?.trim() || fallback,
      code: typeof data.code === 'string' ? data.code : undefined,
    }
  } catch {
    return { message: fallback }
  }
}