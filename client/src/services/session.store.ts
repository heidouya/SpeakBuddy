/**
 * 会话 id 的本地保存。
 *
 * 生词本按会话归属，刷新页面就换一个 id，等于把整本生词弄丢；
 * 所以 id 存在 localStorage 里，下次打开接着用同一个。
 * 服务端认这个 id：会话历史早已丢（内存版），但生词本（Postgres 版）还在。
 */
const STORAGE_KEY = 'speakbuddy.sessionId'

/** 读取上次的会话 id；没有或格式不对就当没有，交给后端新建 */
export function readSessionId(): string | undefined {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value && value.length >= 1 && value.length <= 64 ? value : undefined
  } catch {
    // 隐私模式下 localStorage 可能直接抛错，这不值得拦住对话
    return undefined
  }
}

export function saveSessionId(id: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // 存不下就算了，功能退化成「刷新即换会话」
  }
}

export function clearSessionId(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // 同上
  }
}