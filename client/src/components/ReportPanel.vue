<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '@/services/http'
import { fetchReport } from '@/services/report.service'
import { toolNameLabel, toolStepOutcomeLabel } from '@/utils/tool-step'
import type { PracticeReport } from '@/types/report'

const props = defineProps<{ open: boolean; sessionId?: string }>()
const emit = defineEmits<{ close: [] }>()

const data = ref<PracticeReport | null>(null)
const loading = ref(false)
const error = ref('')

async function load(): Promise<void> {
  if (!props.sessionId) {
    data.value = null
    error.value = '这个标签页还没有会话，先说一句再来看'
    return
  }

  loading.value = true
  error.value = ''
  try {
    data.value = await fetchReport(props.sessionId)
  } catch (caught) {
    error.value = caught instanceof ApiError ? caught.message : '读取复盘报告失败'
  } finally {
    loading.value = false
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      document.body.style.overflow = ''
      return
    }
    document.body.style.overflow = 'hidden'
    void load()
  },
)

onBeforeUnmount(() => {
  document.body.style.overflow = ''
})

const toolRows = computed(() => {
  const report = data.value
  if (!report) return []
  return Object.entries(report.tools.byTool).map(([name, count]) => ({
    name,
    count,
    label: toolNameLabel(name),
  }))
})

const outcomeRows = computed(() => {
  const report = data.value
  if (!report) return []
  return Object.entries(report.tools.byOutcome).map(([outcome, count]) => ({
    outcome,
    count,
    label: toolStepOutcomeLabel(outcome as 'ok' | 'miss' | 'error'),
  }))
})
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog">
      <div
        v-if="open"
        class="overlay"
        role="presentation"
        @click.self="emit('close')"
        @keydown.esc="emit('close')"
      >
        <section
          class="panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-title"
          tabindex="-1"
        >
          <header class="head">
            <div>
              <h2 id="report-title">练习复盘</h2>
              <p class="sub">本轮对话与工具调用的汇总，只读不改上下文。</p>
            </div>
            <div class="head-actions">
              <button
                class="refresh"
                type="button"
                :disabled="loading"
                title="重新读取"
                aria-label="重新读取复盘报告"
                @click="load"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                  :class="{ spinning: loading }"
                >
                  <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                  <path d="M20 5v6h-6" />
                </svg>
              </button>
              <button class="close" type="button" aria-label="关闭复盘报告" @click="emit('close')">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          </header>

          <p v-if="error" class="status status--error">{{ error }}</p>

          <div v-if="data" class="blocks">
            <section class="block">
              <h3>对话轮次</h3>
              <p class="stat">
                共 <strong>{{ data.turns.total }}</strong> 轮（你 {{ data.turns.user }} · Buddy {{ data.turns.assistant }}）
              </p>
              <p v-if="data.scenario" class="stat-muted">情景：{{ data.scenario.title }}</p>
            </section>

            <section class="block">
              <h3>工具调用 · {{ data.tools.total }}</h3>
              <p v-if="toolRows.length === 0" class="stat-muted">这一轮没有调工具。</p>
              <ul v-else class="rows">
                <li v-for="row in toolRows" :key="row.name" class="row">
                  <span>{{ row.label }}</span>
                  <span class="row-count">{{ row.count }}</span>
                </li>
              </ul>
              <ul v-if="outcomeRows.length" class="outcomes">
                <li v-for="row in outcomeRows" :key="row.outcome" class="outcome">
                  {{ row.label }} {{ row.count }}
                </li>
              </ul>
            </section>

            <section class="block">
              <h3>不熟词条</h3>
              <p v-if="data.weakWords.length === 0" class="stat-muted">暂时没有需要留意的存词。</p>
              <ul v-else class="rows">
                <li v-for="word in data.weakWords" :key="word" class="row">
                  <span>{{ word }}</span>
                </li>
              </ul>
            </section>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  justify-content: flex-end;
  background: rgba(12, 16, 28, 0.46);
  backdrop-filter: blur(2px);
}

.panel {
  position: relative;
  width: min(420px, 100%);
  height: 100%;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  background: var(--color-surface);
  border-left: 1px solid var(--color-popover-border);
  box-shadow: var(--shadow-popup);
}

.panel:focus {
  outline: none;
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.head h2 {
  font-size: 17px;
}

.sub {
  margin-top: 4px;
  font-size: 13px;
  color: var(--color-text-muted);
}

.head-actions {
  display: flex;
  gap: 4px;
}

.refresh,
.close {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text-faint);
  cursor: pointer;
}

.refresh:hover,
.close:hover {
  background: var(--color-surface-hover);
  color: var(--color-text);
}

.refresh:disabled {
  cursor: default;
  opacity: 0.6;
}

.refresh svg,
.close svg {
  width: 16px;
  height: 16px;
}

.spinning {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinning {
    animation: none;
  }
}

.blocks {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.block {
  padding: 12px 13px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
}

.block h3 {
  font-size: 13px;
  color: var(--color-text-muted);
  margin-bottom: 6px;
}

.stat {
  font-size: 14px;
}

.stat-muted {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--color-text-faint);
}

.rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
}

.row-count {
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
}

.outcomes {
  display: flex;
  gap: 10px;
  margin-top: 8px;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: var(--color-text-faint);
}

.status {
  padding: 9px 12px;
  border-radius: var(--radius-md);
  font-size: 12.5px;
  line-height: 1.5;
}

.status--error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

.dialog-enter-active,
.dialog-leave-active {
  transition: opacity 0.18s ease;
}

.dialog-enter-active .panel,
.dialog-leave-active .panel {
  transition: transform 0.22s ease;
}

.dialog-enter-from,
.dialog-leave-to {
  opacity: 0;
}

.dialog-enter-from .panel,
.dialog-leave-to .panel {
  transform: translateX(24px);
}

@media (prefers-reduced-motion: reduce) {
  .dialog-enter-active,
  .dialog-leave-active,
  .dialog-enter-active .panel,
  .dialog-leave-active .panel {
    transition: none;
  }
}

@media (max-width: 480px) {
  .panel {
    width: 100%;
    border-left: none;
  }
}
</style>
