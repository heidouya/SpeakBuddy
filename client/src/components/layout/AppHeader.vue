<script setup lang="ts">
import { computed } from 'vue'
import { useBackendHealth } from '@/composables/useBackendHealth'
import { useTheme } from '@/composables/useTheme'

const { state, version, check } = useBackendHealth()
const { theme, toggle } = useTheme()

/** 连通状态文案；窄屏只留圆点，靠 title 和颜色表达 */
const healthText = computed(() => {
  if (state.value === 'checking') return '检测中…'
  return state.value === 'online' ? `已连接 v${version.value}` : '后端未连接'
})

/** 按钮不写字，靠 title / aria-label 说明下一步会切到哪 */
const themeLabel = computed(() => (theme.value === 'dark' ? '切换到浅色模式' : '切换到深色模式'))
</script>

<template>
  <header class="app-header">
    <div class="brand">
      <span class="logo">SB</span>
      <div class="brand-text">
        <strong>SpeakBuddy</strong>
        <span>口语陪练</span>
      </div>
    </div>

    <div class="header-right">
      <!-- 语种选择由使用方填充，放在操作按钮之前 -->
      <slot name="language" />

      <!-- 页面级操作入口（如自动朗读开关）由使用方填充 -->
      <slot name="actions" />

      <div class="health" :class="state" :title="healthText">
        <span class="dot" />
        <span class="label">{{ healthText }}</span>
        <button v-if="state === 'offline'" class="retry" type="button" @click="check">
          重试
        </button>
      </div>

      <!-- 主题切换：深色时显示太阳（点了回浅色），浅色时显示月亮 -->
      <button
        class="theme-toggle"
        type="button"
        :title="themeLabel"
        :aria-label="themeLabel"
        @click="toggle"
      >
        <Transition name="theme-icon" mode="out-in">
          <svg
            v-if="theme === 'dark'"
            key="sun"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2" />
            <path d="M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6" />
          </svg>
          <svg
            v-else
            key="moon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M20.5 14.4A8.4 8.4 0 1 1 9.6 3.5a6.8 6.8 0 0 0 10.9 10.9Z" />
          </svg>
        </Transition>
      </button>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.logo {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--color-primary-grad-from), var(--color-primary-grad-to));
  color: var(--color-on-primary);
  font-size: 13px;
  font-weight: 700;
  display: grid;
  place-items: center;
  letter-spacing: 0.5px;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.brand-text strong {
  font-size: 15px;
}

.brand-text span {
  font-size: 12px;
  color: var(--color-text-muted);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.health {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--color-text-muted);
  padding: 5px 10px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-text-muted);
}

.health.online .dot {
  background: var(--color-success);
}

.health.offline .dot {
  background: var(--color-danger);
}

.retry {
  border: none;
  background: none;
  padding: 0;
  font-size: 12px;
  color: var(--color-primary);
  cursor: pointer;
}

.theme-toggle {
  flex: none;
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}

.theme-toggle:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.theme-toggle:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.theme-toggle svg {
  width: 17px;
  height: 17px;
}

.theme-icon-enter-active,
.theme-icon-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.theme-icon-enter-from {
  opacity: 0;
  transform: rotate(-40deg) scale(0.75);
}

.theme-icon-leave-to {
  opacity: 0;
  transform: rotate(40deg) scale(0.75);
}

@media (prefers-reduced-motion: reduce) {
  .theme-icon-enter-active,
  .theme-icon-leave-active {
    transition: none;
  }
}

/* 窄屏：页头按一行放不下，连通状态只留圆点，详情交给 title */
@media (max-width: 640px) {
  .app-header {
    padding: 12px 14px;
    gap: 10px;
  }

  .header-right {
    gap: 8px;
  }

  .health {
    padding: 5px 8px;
  }

  .health .label {
    display: none;
  }
}

/* 再窄一点（手机）：去掉副标题，把位置留给语种和工具按钮 */
@media (max-width: 560px) {
  .app-header {
    padding: 10px 12px;
    gap: 8px;
  }

  .brand-text {
    display: none;
  }

  .header-right {
    gap: 6px;
  }
}
</style>