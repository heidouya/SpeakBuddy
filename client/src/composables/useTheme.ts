import { ref, watch } from 'vue'

/** 界面主题：只分浅色和深色，跟随系统或用户手动选择 */
export type ThemeMode = 'light' | 'dark'

const STORAGE_KEY = 'speakbuddy.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function readStored(): ThemeMode | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' ? stored : null
  } catch {
    return null
  }
}

function systemTheme(): ThemeMode {
  return window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light'
}

/** 用户手动选过就不再跟系统走，没选过就跟着系统变 */
let explicit = readStored() !== null

const theme = ref<ThemeMode>(readStored() ?? systemTheme())

function apply(value: ThemeMode): void {
  document.documentElement.dataset.theme = value
}

apply(theme.value)

watch(theme, (value) => {
  apply(value)
  try {
    window.localStorage.setItem(STORAGE_KEY, value)
  } catch {
    // 隐私模式下写不进去，本次会话内仍然生效
  }
})

window.matchMedia?.(DARK_QUERY).addEventListener?.('change', (event) => {
  if (!explicit) {
    theme.value = event.matches ? 'dark' : 'light'
  }
})

export function useTheme() {
  function toggle(): void {
    explicit = true
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
  }

  return { theme, toggle }
}