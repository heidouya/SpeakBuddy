<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '@/services/http'
import { fetchVocab } from '@/services/vocab.service'
import type { ReviewStatus, VocabEntry, VocabListResponse } from '@/types/vocab'

/** 掌握度档位的展示文案与样式类；后端给的枚举对齐这套口径 */
const STATUS_META: Record<ReviewStatus, { label: string; cls: string }> = {
  new: { label: '新词', cls: 'status--new' },
  reviewing: { label: '复习中', cls: 'status--reviewing' },
  mastered: { label: '已掌握', cls: 'status--mastered' },
}

function statusMeta(entry: VocabEntry): { label: string; cls: string } {
  return STATUS_META[entry.status] ?? STATUS_META.new
}

/**
 * 生词本抽屉：把 save_vocab 存下来的词摊开给人看。
 *
 * 刻意只读。入口是对话（「记一下这个词」），这里不提供手动新增——
 * 少一个表单，也就少一个「为什么我加的词和模型记的不一样」的解释。
 */
const props = defineProps<{ open: boolean; sessionId?: string }>()
const emit = defineEmits<{ close: [] }>()

const data = ref<VocabListResponse | null>(null)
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
    data.value = await fetchVocab(props.sessionId)
  } catch (caught) {
    error.value = caught instanceof ApiError ? caught.message : '读取生词本失败'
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

const entries = computed<VocabEntry[]>(() => data.value?.entries ?? [])

/** 只在内存存储时才提示：这是「刷新没事、重启会丢」的关键差别 */
const volatile = computed(() => data.value?.storage === 'memory')

function fmtDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 复习次数与最近复习时间；没复习过就不显示这一行 */
function reviewMeta(entry: VocabEntry): string {
  if (!entry.reviewCount) {
    return ''
  }
  const last = entry.lastReviewAt ? ` · 最近复习 ${fmtDate(entry.lastReviewAt)}` : ''
  return `复习 ${entry.reviewCount} 次${last}`
}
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
          aria-labelledby="vocab-title"
          tabindex="-1"
        >
          <header class="head">
            <div>
              <h2 id="vocab-title">生词本</h2>
              <p class="sub">
                对话里说「记一下这个词」，它就会出现在这里。共
                <strong>{{ entries.length }}</strong> 条。
              </p>
            </div>
            <div class="head-actions">
              <button
                class="refresh"
                type="button"
                :disabled="loading"
                title="重新读取"
                aria-label="重新读取生词本"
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
              <button class="close" type="button" aria-label="关闭生词本" @click="emit('close')">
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

          <p v-if="volatile" class="status status--warn">
            当前是内存存储：后端一重启，这些词就没了。配上数据库连接串才会真正留下。
          </p>

          <p v-if="!loading && !error && entries.length === 0" class="empty">
            还没有词条。下次说「记一下 borrow，我刚说了 Can I borrow your pen?」
            试试——它会连同那句话一起存进来。
          </p>

          <ul v-if="entries.length > 0" class="entries">
            <li v-for="entry in entries" :key="entry.id" class="entry">
              <div class="entry-top">
                <strong class="word">{{ entry.word }}</strong>
                <span class="lang">{{ entry.language }}</span>
                <span class="status-badge" :class="statusMeta(entry).cls">{{ statusMeta(entry).label }}</span>
                <time class="time" :datetime="entry.createdAt">{{ fmtDate(entry.createdAt) }}</time>
              </div>
              <p class="sentence">{{ entry.sentence }}</p>
              <p v-if="entry.source" class="source">出处：{{ entry.source }}</p>
              <p v-if="reviewMeta(entry)" class="review">{{ reviewMeta(entry) }}</p>
            </li>
          </ul>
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

.empty {
  padding: 18px 14px;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  font-size: 13px;
  line-height: 1.6;
  color: var(--color-text-muted);
  text-align: center;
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

.status--warn {
  color: var(--color-warning);
  background: var(--color-warning-soft);
}

.entries {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.entry {
  padding: 12px 13px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
}

.entry-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.word {
  font-size: 15px;
  word-break: break-word;
}

.lang {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 11px;
  text-transform: uppercase;
}

.status-badge {
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 11px;
}

.status-badge.status--new {
  background: var(--color-surface-hover);
  color: var(--color-text-muted);
}

.status-badge.status--reviewing {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.status-badge.status--mastered {
  background: var(--color-surface-hover);
  color: var(--color-success);
}

.time {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--color-text-faint);
  font-variant-numeric: tabular-nums;
}

.sentence {
  margin-top: 6px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--color-text-muted);
  word-break: break-word;
}

.source {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--color-text-faint);
}

.review {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--color-text-faint);
}

/* 抽屉进出：从右侧滑入 */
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