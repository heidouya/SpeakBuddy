import { onMounted, ref, type Ref } from 'vue'
import { fetchHealth } from '@/services/health.service'

export type BackendHealthState = 'checking' | 'online' | 'offline'

export interface UseBackendHealth {
  /** 后端连通状态 */
  state: Ref<BackendHealthState>
  /** 后端版本号，未连通时为空串 */
  version: Ref<string>
  /** 手动重新探测，页面上的「重新检测」按钮会用到 */
  check: () => Promise<void>
}

/**
 * 探测后端可用性。
 * 逻辑从组件里抽出来，后续在页头、设置页等多处展示时复用同一份状态逻辑。
 */
export function useBackendHealth(): UseBackendHealth {
  const state = ref<BackendHealthState>('checking')
  const version = ref('')

  async function check(): Promise<void> {
    state.value = 'checking'
    try {
      const health = await fetchHealth()
      version.value = health.version
      state.value = 'online'
    } catch {
      version.value = ''
      state.value = 'offline'
    }
  }

  onMounted(check)

  return { state, version, check }
}