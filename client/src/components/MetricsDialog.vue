<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '@/services/http'
import { fetchMetrics, saveMetricsToken, savedMetricsToken } from '@/services/metrics.service'
import type { LlmCallKind, LlmCallOutcome, LlmCallTrace, LlmMetricsSnapshot } from '@/types/metrics'
import type { LlmProviderId } from '@/types/llm'

/**
 * 运行指标面板：把 GET /api/metrics 的快照摊开给人看。
 *
 * 面向的是「刚才那次为什么慢 / 有没有偷偷换厂商」这类问题，
 * 所以只展示计数、分布、分位数和最近流水，不做趋势图——快照本来就没有历史。
 */
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const PROVIDER_LABEL: Record<LlmProviderId, string> = {
  deepseek: 'DeepSeek',
  moonshot: 'Moonshot',
  dashscope: '通义千问',
  zhipu: '智谱',
  openai: 'OpenAI',
}

const KIND_LABEL: Record<LlmCallKind, string> = {
  chat: '对话',
  stream: '流式',
  verify: '校验密钥',
}

const OUTCOME_LABEL: Record<LlmCallOutcome, string> = {
  ok: '正常',
  error: '报错',
  aborted: '中断',
}

const snapshot = ref<LlmMetricsSnapshot | null>(null)
const loading = ref(false)
const error = ref('')
/** 后端配了 METRICS_TOKEN 时会 403，这时才让人填令牌 */
const needsToken = ref(false)
const tokenInput = ref(savedMetricsToken())

/** 打开时每 5 秒拉一次，边说话边看数字变化 */
const REFRESH_MS = 5000
let timer: number | undefined

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    snapshot.value = await fetchMetrics()
    needsToken.value = false
  } catch (caught) {
    const code = caught instanceof ApiError ? caught.code : undefined
    if (code === 'metrics_forbidden') {
      needsToken.value = true
      error.value = '后端设了访问令牌，填上才能看'
    } else {
      error.value = caught instanceof Error ? caught.message : '读取指标失败'
    }
  } finally {
    loading.value = false
  }
}

function submitToken(): void {
  const token = tokenInput.value.trim()
  saveMetricsToken(token)
  if (token) {
    void load()
  }
}

function stopTimer(): void {
  window.clearInterval(timer)
  timer = undefined
}

watch(
  () => props.open,
  (open) => {
    stopTimer()
    if (!open) {
      document.body.style.overflow = ''
      return
    }
    document.body.style.overflow = 'hidden'
    void load()
    timer = window.setInterval(() => {
      // 已经出错（含等令牌）就别继续自动打，免得一直撞 403
      if (!error.value) {
        void load()
      }
    }, REFRESH_MS)
  },
)

onBeforeUnmount(() => {
  stopTimer()
  document.body.style.overflow = ''
})

const successRate = computed(() => {
  const value = snapshot.value
  if (!value || value.total === 0) {
    return '—'
  }
  return percent(value.byOutcome.ok / value.total)
})

const uptime = computed(() => {
  const value = snapshot.value
  if (!value) {
    return ''
  }
  const minutes = Math.max(1, Math.round((value.at - value.startedAt) / 60000))
  return minutes < 60 ? `${minutes} 分钟` : `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`
})

const codes = computed(() =>
  Object.entries(snapshot.value?.byCode ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => ({ code, count })),
)

const providers = computed(() =>
  Object.entries(snapshot.value?.byProvider ?? {})
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([id, count]) => ({ id: id as LlmProviderId, count: count ?? 0 })),
)

/** 横条长度按「占多少份额」算，比按最大值归一更能看出结构 */
const codeBase = computed(() =>
  Math.max(1, snapshot.value ? snapshot.value.byOutcome.error + snapshot.value.byOutcome.aborted : 1),
)
const providerBase = computed(() =>
  Math.max(1, providers.value.reduce((sum, item) => sum + item.count, 0)),
)

/** agent 循环里被调过的工具，按次数从多到少 */
const tools = computed(() =>
  Object.entries(snapshot.value?.tools.byTool ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count })),
)
const toolBase = computed(() => Math.max(1, tools.value.reduce((sum, item) => sum + item.count, 0)))

/** 最近的流水按新到旧排，最新的第一条 */
const recent = computed(() => [...(snapshot.value?.recent ?? [])].reverse())

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`
}

function fmtMs(value: number | undefined): string {
  if (value === undefined) {
    return '—'
  }
  return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${Math.round(value)}ms`
}

function fmtClock(at: number): string {
  const date = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function fmtChain(trace: LlmCallTrace): string {
  return trace.providers.map((id) => PROVIDER_LABEL[id] ?? id).join(' → ')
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
          aria-labelledby="metrics-title"
          tabindex="-1"
        >
          <header class="head">
            <h2 id="metrics-title">运行指标</h2>
            <p class="sub">
              进程内统计，重启清零；只有次数、耗时和厂商，不含对话内容。
              <span v-if="uptime">已运行 {{ uptime }}。</span>
            </p>
            <button class="close" type="button" aria-label="关闭运行指标" @click="emit('close')">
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
          </header>

          <div v-if="needsToken" class="token-block">
            <label class="label" for="metrics-token">访问令牌</label>
            <div class="token-field">
              <input
                id="metrics-token"
                v-model="tokenInput"
                type="password"
                placeholder="METRICS_TOKEN 的值"
                autocomplete="off"
                spellcheck="false"
                @keydown.enter.prevent="submitToken"
              />
              <button class="btn-primary" type="button" @click="submitToken">查看</button>
            </div>
            <p class="field-hint">令牌只存在这个标签页里，关掉就没了。</p>
          </div>

          <p v-if="error && !needsToken" class="status status--error">{{ error }}</p>

          <!-- 一条记录都没有：先说明白为什么是空的，别让人以为是坏了 -->
          <p v-if="snapshot && snapshot.total === 0" class="empty">
            还没有调用记录。回去说一句，这里就会长出数字。
          </p>

          <template v-if="snapshot && snapshot.total > 0">
            <div class="kpis">
              <div class="kpi">
                <span class="kpi-label">总调用</span>
                <strong class="kpi-value">{{ snapshot.total }}</strong>
              </div>
              <div class="kpi">
                <span class="kpi-label">成功率</span>
                <strong class="kpi-value">{{ successRate }}</strong>
              </div>
              <div class="kpi" :class="{ 'is-warn': snapshot.fallback.count > 0 }">
                <span class="kpi-label">回退率</span>
                <strong class="kpi-value">{{ percent(snapshot.fallback.rate) }}</strong>
                <span class="kpi-foot">{{ snapshot.fallback.count }} 次换了厂商</span>
              </div>
              <div class="kpi">
                <span class="kpi-label">首字 p95</span>
                <strong class="kpi-value">{{ fmtMs(snapshot.latency.firstToken.p95) }}</strong>
                <span class="kpi-foot">中位 {{ fmtMs(snapshot.latency.firstToken.p50) }}</span>
              </div>
            </div>

            <!-- 限流拦截不发起模型调用，混进成功率会让人误判模型质量，单独说一句 -->
            <p v-if="snapshot.rateLimited > 0" class="limit-note">
              另有 {{ snapshot.rateLimited }} 次请求被按 IP 限流拦下，未发起模型调用。
            </p>

            <div class="block">
              <p class="label">耗时（样本数 {{ snapshot.latency.total.count }}）</p>
              <table class="grid">
                <thead>
                  <tr>
                    <th scope="col">指标</th>
                    <th scope="col">p50</th>
                    <th scope="col">p95</th>
                    <th scope="col">最长</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">首字</th>
                    <td>{{ fmtMs(snapshot.latency.firstToken.p50) }}</td>
                    <td>{{ fmtMs(snapshot.latency.firstToken.p95) }}</td>
                    <td>{{ fmtMs(snapshot.latency.firstToken.max) }}</td>
                  </tr>
                  <tr>
                    <th scope="row">整段</th>
                    <td>{{ fmtMs(snapshot.latency.total.p50) }}</td>
                    <td>{{ fmtMs(snapshot.latency.total.p95) }}</td>
                    <td>{{ fmtMs(snapshot.latency.total.max) }}</td>
                  </tr>
                </tbody>
              </table>
              <p class="field-hint">首字只统计流式请求；分位数取真实样本，不做插值。</p>
            </div>

            <div v-if="codes.length > 0" class="block">
              <p class="label">失败原因</p>
              <ul class="bars">
                <li v-for="item in codes" :key="item.code">
                  <span class="bar-key">{{ item.code }}</span>
                  <span class="bar-track">
                    <span class="bar-fill" :style="{ width: `${(item.count / codeBase) * 100}%` }" />
                  </span>
                  <span class="bar-count">{{ item.count }}</span>
                </li>
              </ul>
            </div>

            <div v-if="providers.length > 0" class="block">
              <p class="label">厂商尝试次数</p>
              <ul class="bars">
                <li v-for="item in providers" :key="item.id">
                  <span class="bar-key">{{ PROVIDER_LABEL[item.id] ?? item.id }}</span>
                  <span class="bar-track">
                    <span
                      class="bar-fill"
                      :style="{ width: `${(item.count / providerBase) * 100}%` }"
                    />
                  </span>
                  <span class="bar-count">{{ item.count }}</span>
                </li>
              </ul>
            </div>

            <div v-if="tools.length > 0" class="block">
              <p class="label">工具调用</p>
              <ul class="bars">
                <li v-for="item in tools" :key="item.name">
                  <span class="bar-key">{{ item.name }}</span>
                  <span class="bar-track">
                    <span
                      class="bar-fill"
                      :style="{ width: `${(item.count / toolBase) * 100}%` }"
                    />
                  </span>
                  <span class="bar-count">{{ item.count }}</span>
                </li>
              </ul>
              <p class="field-hint">
                共 {{ snapshot.tools.total }} 次，其中 {{ snapshot.tools.byOutcome.miss }} 次词表里没有、{{
                  snapshot.tools.byOutcome.error
                }} 次出错；耗时 p50 {{ fmtMs(snapshot.tools.latency.p50) }}、p95
                {{ fmtMs(snapshot.tools.latency.p95) }}。查不到和出错都会把说明回填给模型，对话不会因此中断。
              </p>
            </div>

            <div class="block">
              <p class="label">最近 {{ recent.length }} 次调用</p>
              <ul class="traces">
                <li v-for="trace in recent" :key="`${trace.at}-${trace.attempts}`" class="trace">
                  <div class="trace-head">
                    <span class="trace-time">{{ fmtClock(trace.at) }}</span>
                    <span class="trace-kind">{{ KIND_LABEL[trace.kind] }}</span>
                    <span class="trace-outcome" :class="`is-${trace.outcome}`">
                      {{ OUTCOME_LABEL[trace.outcome] }}
                    </span>
                    <span v-if="trace.fallback" class="trace-tag">回退</span>
                    <span v-if="trace.attempts > 1" class="trace-attempts">{{ trace.attempts }} 次尝试</span>
                  </div>
                  <div class="trace-body">
                    <span class="trace-chain">{{ fmtChain(trace) }}</span>
                    <span v-if="trace.code" class="trace-code">{{ trace.code }}</span>
                    <span class="trace-cost">
                      首字 {{ fmtMs(trace.firstTokenMs) }} · 整段 {{ fmtMs(trace.totalMs) }}
                      <template v-if="trace.chars !== undefined"> · {{ trace.chars }} 字</template>
                    </span>
                  </div>
                </li>
              </ul>
            </div>
          </template>

          <div class="foot">
            <button class="btn-ghost" type="button" :disabled="loading" @click="load">
              {{ loading ? '读取中…' : '立即刷新' }}
            </button>
            <span class="foot-hint">打开期间每 5 秒自动刷新</span>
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
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(12, 16, 28, 0.46);
  backdrop-filter: blur(2px);
}

.panel {
  position: relative;
  width: min(560px, 100%);
  max-height: 90vh;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  background: var(--color-surface);
  border: 1px solid var(--color-popover-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-popup);
}

.panel:focus {
  outline: none;
}

.head h2 {
  font-size: 17px;
}

.sub {
  margin-top: 4px;
  padding-right: 28px;
  font-size: 13px;
  color: var(--color-text-muted);
}

.close {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text-faint);
  cursor: pointer;
}

.close:hover {
  background: var(--color-surface-hover);
  color: var(--color-text);
}

.close svg {
  width: 16px;
  height: 16px;
}

.empty {
  padding: 18px 14px;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  font-size: 13px;
  color: var(--color-text-muted);
  text-align: center;
}

.status {
  padding: 9px 12px;
  border-radius: var(--radius-md);
  font-size: 12.5px;
}

.status--error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

.token-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.token-field {
  display: flex;
  gap: 8px;
}

.token-field input {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
  color: var(--color-text);
  font-size: 13px;
  outline: none;
}

.token-field input:focus {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-ring);
}

.field-hint {
  font-size: 12px;
  color: var(--color-text-faint);
}

.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
}

.kpi.is-warn {
  border-color: var(--color-warning);
  background: var(--color-warning-soft);
}

.kpi-label {
  font-size: 11.5px;
  color: var(--color-text-muted);
}

.kpi-value {
  font-size: 18px;
  font-weight: 650;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.kpi-foot {
  font-size: 11px;
  color: var(--color-text-faint);
}

.limit-note {
  font-size: 12px;
  color: var(--color-warning);
}

.block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.grid {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.grid th,
.grid td {
  padding: 7px 8px;
  text-align: right;
  border-bottom: 1px solid var(--color-border);
}

.grid thead th {
  font-weight: 500;
  color: var(--color-text-faint);
  font-size: 11.5px;
}

.grid tbody th[scope='row'] {
  text-align: left;
  font-weight: 500;
  color: var(--color-text-muted);
}

.grid th:first-child,
.grid td:first-child {
  text-align: left;
}

.bars {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bars li {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr) 40px;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
}

.bar-key {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--color-text-muted);
}

.bar-track {
  height: 6px;
  border-radius: 999px;
  background: var(--color-surface-hover);
  overflow: hidden;
}

.bar-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--color-primary-grad-to);
}

.bar-count {
  text-align: right;
  color: var(--color-text-faint);
  font-variant-numeric: tabular-nums;
}

.traces {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.trace {
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
}

.trace-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--color-text-faint);
}

.trace-time {
  font-variant-numeric: tabular-nums;
}

.trace-kind {
  color: var(--color-text-muted);
}

.trace-outcome {
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
}

.trace-outcome.is-ok {
  color: var(--color-success);
  background: color-mix(in srgb, var(--color-success) 12%, transparent);
}

.trace-outcome.is-error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

.trace-outcome.is-aborted {
  color: var(--color-text-muted);
  background: var(--color-surface-hover);
}

.trace-tag {
  padding: 0 6px;
  border-radius: 999px;
  color: var(--color-warning);
  background: var(--color-warning-soft);
}

.trace-attempts {
  color: var(--color-text-muted);
}

.trace-body {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
}

.trace-chain {
  color: var(--color-text);
}

.trace-code {
  padding: 0 6px;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

.trace-cost {
  color: var(--color-text-faint);
  font-variant-numeric: tabular-nums;
}

.foot {
  display: flex;
  align-items: center;
  gap: 10px;
}

.foot-hint {
  font-size: 11.5px;
  color: var(--color-text-faint);
}

.btn-primary,
.btn-ghost {
  height: 36px;
  padding: 0 16px;
  border-radius: 10px;
  font-size: 13.5px;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.btn-primary {
  border: 1px solid transparent;
  background: var(--color-primary-fill);
  color: var(--color-on-primary);
  font-weight: 600;
}

.btn-primary:hover {
  opacity: 0.9;
}

.btn-ghost {
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-muted);
}

.btn-ghost:hover:not(:disabled) {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.btn-ghost:disabled {
  opacity: 0.6;
  cursor: default;
}

/* 弹窗进出：与设置面板保持同一节奏 */
.dialog-enter-active,
.dialog-leave-active {
  transition: opacity 0.18s ease;
}

.dialog-enter-active .panel,
.dialog-leave-active .panel {
  transition: transform 0.18s ease, opacity 0.18s ease;
}

.dialog-enter-from,
.dialog-leave-to {
  opacity: 0;
}

.dialog-enter-from .panel,
.dialog-leave-to .panel {
  transform: translateY(8px) scale(0.99);
  opacity: 0;
}

@media (max-width: 560px) {
  .kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .bars li {
    grid-template-columns: 84px minmax(0, 1fr) 32px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dialog-enter-active,
  .dialog-leave-active,
  .dialog-enter-active .panel,
  .dialog-leave-active .panel {
    transition: none;
  }
}
</style>