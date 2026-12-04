/**
 * 极简 HTTP 封装。
 * 现阶段只做三件事：统一前缀、统一 JSON、统一错误。
 * 后续换成 axios 或加拦截器时，只需要改这一个文件。
 */

const API_PREFIX = '/api'

export class ApiError extends Error {
  /** HTTP 状态码，网络错误时为 0 */
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** 普通对象按 JSON 发送；FormData 原样发送（浏览器自动带 boundary） */
  body?: unknown
  signal?: AbortSignal
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  const payload = body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body)

  let response: Response
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      headers:
        body === undefined || isFormData ? undefined : { 'Content-Type': 'application/json' },
      body: payload,
      signal,
    })
  } catch (error) {
    // fetch 只有网络层失败才会 reject，业务错误都在 response.ok 里判断
    throw new ApiError(error instanceof Error ? error.message : '网络请求失败', 0)
  }

  if (!response.ok) {
    throw new ApiError(await readErrorMessage(response), response.status)
  }

  return (await response.json()) as T
}

/**
 * NestJS 的错误响应形如 { message: string | string[] }，
 * 这里取出来直接展示，避免前端只能看到「请求失败（500）」这种无用信息。
 */
async function readErrorMessage(response: Response): Promise<string> {
  const fallback = `请求失败（${response.status}）`
  try {
    const data = (await response.json()) as { message?: string | string[] }
    const raw = Array.isArray(data.message) ? data.message.join('；') : data.message
    return raw?.trim() || fallback
  } catch {
    return fallback
  }
}