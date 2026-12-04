import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { fetchHealth } from '@/services/health.service'

export type BackendHealthState = 'checking' | 'online' | 'offline'

export interface UseBackendHealth {
  /** 后端连通状态，页面据此决定形象表情与录音是否可用 */
  state: Ref<BackendHealthState>
  /** 后端版本号，未连通时为空串 */
  version: Ref<string>
  /** 手动重新探测，形象下方的「重试连接」按钮会用到 */
  check: () => Promise<void>
  /** 请求层发现连不上时主动降级，避免一直显示「已连接」 */
  markOffline: () => void
}

/** 掉线后静默重试的间隔：服务端恢复时不用用户再点一次 */
const RETRY_INTERVAL = 10000

/**
 * 探测后端可用性。
 * 状态只有一份，形象、提示位、录音按钮都从这里读。
 */
export function useBackendHealth(): UseBackendHealth {
  const state = ref<BackendHealthState>('checking')
  const version = ref('')

  let pollTimer: number | undefined

  function clearPoll(): void {
    window.clearTimeout(pollTimer)
    pollTimer = undefined
  }

  function schedulePoll(): void {
    clearPoll()
    if (state.value !== 'offline') {
      return
    }
    pollTimer = window.setTimeout(() => {
      void probe(true)
    }, RETRY_INTERVAL)
  }

  /** silent 为 true 时不切到「检测中」，避免形象在后台重试时闪一下 */
  async function probe(silent: boolean): Promise<void> {
    if (!silent) {
      state.value = 'checking'
    }

    try {
      const health = await fetchHealth()
      version.value = health.version
      state.value = 'online'
    } catch {
      version.value = ''
      state.value = 'offline'
    }

    schedulePoll()
  }

  function check(): Promise<void> {
    return probe(false)
  }

  function markOffline(): void {
    if (state.value !== 'online') {
      return
    }
    state.value = 'offline'
    schedulePoll()
  }

  onMounted(() => {
    void check()
  })

  onBeforeUnmount(clearPoll)

  return { state, version, check, markOffline }
}