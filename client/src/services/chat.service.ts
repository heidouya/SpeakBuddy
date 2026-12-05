import { ApiError, readApiError } from './http'
import { llmRequestHeaders } from './llm-key.store'
import type { SendMessagePayload, SendMessageResponse, ToolStep } from '@/types/chat'

const API_PREFIX = '/api'

/** 非流式接口，保留给不支持流式的回退路径与现有调用方 */
export function sendMessage(payload: SendMessagePayload): Promise<SendMessageResponse> {
  return fetch(`${API_PREFIX}/chat/message`, {
    method: 'POST',
    headers: { ...llmRequestHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(async (response) => {
    if (!response.ok) {
      const { message, code, retryAfterMs } = await readApiError(response)
      throw new ApiError(message, response.status, code, retryAfterMs)
    }
    return (await response.json()) as SendMessageResponse
  })
}

export interface StreamCallbacks {
  /** 后端分配（或复用）的会话 id，通常比第一段文字更早到 */
  onSession?: (sessionId: string) => void
  /** 一段增量文本 */
  onDelta?: (text: string) => void
  /** 一次工具调用完成；用于界面上排过程时间线 */
  onTool?: (step: ToolStep) => void
}

export interface StreamResult {
  sessionId: string
  reply: string
  /** 从发请求到第一段文字到达的毫秒数，用来观察首字延迟 */
  firstTokenMs: number
  /** 整段回复收完的毫秒数 */
  totalMs: number
}

interface SseBlock {
  event: string
  data: string
}

/** SSE 以空行分隔事件，事件内是 `event:` 与 `data:` 行 */
function parseBlock(block: string): SseBlock {
  let event = 'message'
  const data: string[] = []

  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\r$/, '')
    if (line.startsWith('event:')) {
      event = line.slice('event:'.length).trim()
    } else if (line.startsWith('data:')) {
      data.push(line.slice('data:'.length).replace(/^ /, ''))
    }
  }

  return { event, data: data.join('\n') }
}

/**
 * 流式对话。返回时整条回复已经收完，中途的分段通过回调交出去。
 *
 * 用 fetch + ReadableStream 而不是 EventSource：EventSource 只能发 GET，
 * 而这里要把请求体和访客密钥一起带过去。
 *
 * 出错时抛 ApiError，code 与后端 error 事件里的 code 一致，
 * 上层沿用 describeError 那套分派逻辑即可。
 */
export async function streamMessage(
  payload: SendMessagePayload,
  callbacks: StreamCallbacks = {},
  signal?: AbortSignal,
): Promise<StreamResult> {
  const startedAt = performance.now()

  let response: Response
  try {
    response = await fetch(`${API_PREFIX}/chat/stream`, {
      method: 'POST',
      headers: {
        ...llmRequestHeaders(),
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    throw new ApiError(message || '网络请求失败', 0, 'network_error')
  }

  if (!response.ok) {
    const { message, code, retryAfterMs } = await readApiError(response)
    throw new ApiError(message, response.status, code, retryAfterMs)
  }

  const reader = response.body?.getReader()
  if (!reader) {
    throw new ApiError('当前浏览器不支持流式回复，请换用新版 Chrome 或 Edge', 0, 'stream_unsupported')
  }

  const decoder = new TextDecoder()
  let buffer = ''
  let reply = ''
  let sessionId = ''
  let firstTokenMs = 0
  let finished = false

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }

      buffer += decoder.decode(value, { stream: true })

      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        boundary = buffer.indexOf('\n\n')

        const { event, data } = parseBlock(block)
        if (!data) {
          continue
        }

        if (event === 'session') {
          sessionId = (JSON.parse(data) as { sessionId: string }).sessionId
          callbacks.onSession?.(sessionId)
        } else if (event === 'delta') {
          const text = (JSON.parse(data) as { text: string }).text
          if (firstTokenMs === 0) {
            firstTokenMs = Math.round(performance.now() - startedAt)
          }
          reply += text
          callbacks.onDelta?.(text)
        } else if (event === 'tool') {
          const step = JSON.parse(data) as ToolStep
          callbacks.onTool?.(step)
        } else if (event === 'done') {
          finished = true
          reply = (JSON.parse(data) as { reply: string }).reply
        } else if (event === 'error') {
          const payloadError = JSON.parse(data) as { message: string; code?: string }
          throw new ApiError(payloadError.message, 0, payloadError.code)
        }
      }
    }
  } finally {
    reader.cancel().catch(() => undefined)
  }

  if (!finished) {
    // 连接断了但没收到 done：这段回复是半截的，不能当成正常结果
    throw new ApiError('回复中途断了，请再说一次', 0, 'stream_incomplete')
  }

  return {
    sessionId,
    reply,
    firstTokenMs,
    totalMs: Math.round(performance.now() - startedAt),
  }
}