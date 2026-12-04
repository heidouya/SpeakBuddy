<script setup lang="ts">
import { computed } from 'vue'
import { useBackendHealth } from '@/composables/useBackendHealth'

const { state, version, check } = useBackendHealth()

/** 连通状态文案；窄屏只留圆点，靠 title 和颜色表达 */
const healthText = computed(() => {
  if (state.value === 'checking') return '检测中…'
  return state.value === 'online' ? `已连接 v${version.value}` : '后端未连接'
})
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
  background: linear-gradient(135deg, #8aa0ff, #4f6ef7);
  color: #fff;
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
</style>