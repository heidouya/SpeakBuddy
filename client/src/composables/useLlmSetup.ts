import { computed, ref } from 'vue'
import { fetchLlmConfig } from '@/services/llm.service'
import { clearStoredKey, loadStoredKey, saveStoredKey } from '@/services/llm-key.store'
import type { LlmConfigResponse, LlmKeySettings } from '@/types/llm'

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

  /** 缺密钥时不弹窗：首屏引导卡片已经把三步说清楚了，面板等用户点按钮再开 */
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
  }
}