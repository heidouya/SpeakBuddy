import { computed, ref } from 'vue'
import { fetchLlmConfig } from '@/services/llm.service'
import { clearStoredKey, loadStoredKey, saveStoredKey } from '@/services/llm-key.store'
import type { LlmConfigResponse, LlmKeySettings } from '@/types/llm'

const ONBOARDED_KEY = 'speakbuddy:llm-onboarded'

/**
 * 大模型接入状态，模块级单例。
 * 页头的设置按钮、首屏引导卡片、设置弹窗都读同一份，避免各弹各的。
 */
const saved = ref<LlmKeySettings | null>(loadStoredKey())
const config = ref<LlmConfigResponse | null>(null)
const loading = ref(false)
const dialogOpen = ref(false)
const dialogNotice = ref('')

export function useLlmSetup() {
  /** 已经能聊：自己填了密钥，或者站点自带密钥 */
  const ready = computed(() => saved.value !== null || config.value?.serverKeyConfigured === true)

  /** 站点没配密钥、访客也没填：必须先引导填写 */
  const blocked = computed(() => config.value !== null && !ready.value)

  async function loadConfig(): Promise<void> {
    loading.value = true
    try {
      config.value = await fetchLlmConfig()
    } catch {
      // 后端没起来时不拦人，页头已经会提示未连接
      config.value = null
    } finally {
      loading.value = false
    }
  }

  function openDialog(notice = ''): void {
    dialogNotice.value = notice
    dialogOpen.value = true
  }

  function closeDialog(): void {
    dialogOpen.value = false
    dialogNotice.value = ''
  }

  function save(settings: LlmKeySettings): void {
    saveStoredKey(settings)
    saved.value = settings
  }

  function clear(): void {
    clearStoredKey()
    saved.value = null
  }

  /** 首次访问且缺密钥时自动弹一次设置面板，之后只留引导卡片，不再打扰 */
  function openOnboardingOnce(): void {
    if (!blocked.value) {
      return
    }
    try {
      if (window.localStorage.getItem(ONBOARDED_KEY)) {
        return
      }
      window.localStorage.setItem(ONBOARDED_KEY, '1')
    } catch {
      // 隐私模式下写不了 localStorage，就每次都弹一次，功能不受影响
    }
    openDialog()
  }

  return {
    saved,
    config,
    loading,
    dialogOpen,
    dialogNotice,
    ready,
    blocked,
    loadConfig,
    openDialog,
    closeDialog,
    save,
    clear,
    openOnboardingOnce,
  }
}