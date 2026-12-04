<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { maskKey } from '@/services/llm-key.store'
import { verifyLlmKey } from '@/services/llm.service'
import type {
  LlmConfigResponse,
  LlmKeySettings,
  LlmProviderId,
  LlmProviderOption,
} from '@/types/llm'

/**
 * 大模型设置面板。
 * 只做三件事：选厂商、填密钥、真调一次确认能用。
 * 密钥保存在浏览器里，这里不回显完整值以外的东西，也不上报。
 */
const props = defineProps<{
  open: boolean
  config: LlmConfigResponse | null
  /** 已经保存过的凭据，用来回填和「清除」 */
  saved: LlmKeySettings | null
  /** 打开时想额外说一句，例如「密钥失效了」 */
  notice?: string
  /** 初次打开时预选的厂商 */
  defaultProvider?: LlmProviderId
}>()

const emit = defineEmits<{
  close: []
  saved: [settings: LlmKeySettings]
  cleared: []
  /** 拿不到厂商列表时重新拉一次 */
  reload: []
}>()

const provider = ref<LlmProviderId | null>(null)
const apiKey = ref('')
const reveal = ref(false)
const testing = ref(false)
const error = ref('')
const successText = ref('')
/** 状态行配色：连接成功用绿，清除之类的说明用中性灰 */
const successTone = ref<'ok' | 'info'>('ok')
/** 清除是两段式：第一下变成「确认清除？」，三秒没动就退回 */
const confirmClear = ref(false)
/**
 * 每个厂商各记一份草稿。
 * 密钥是按厂商签发的，切换时必须换掉输入框内容，否则会拿 A 的 Key 去请求 B；
 * 记草稿是为了切回来时不丢刚输入的内容。
 */
const drafts = ref<Partial<Record<LlmProviderId, string>>>({})
const keyInput = ref<HTMLInputElement | null>(null)

const providers = computed<LlmProviderOption[]>(() => props.config?.providers ?? [])
const selected = computed<LlmProviderOption | null>(
  () => providers.value.find((item) => item.id === provider.value) ?? null,
)

/** 已经存过密钥时，用状态条明示「现在用的是哪把」，清除按钮也放在这里 */
const hasSaved = computed(() => props.saved !== null)
const savedLabel = computed(
  () => providers.value.find((item) => item.id === props.saved?.provider)?.label ?? '自定义厂商',
)
const savedMask = computed(() => (props.saved ? maskKey(props.saved.apiKey) : ''))
/** 已保存的那把是不是当前选中厂商的；不是就别让人以为它生效了 */
const savedInUse = computed(
  () => props.saved !== null && props.saved.provider === provider.value,
)

const canSubmit = computed(() => !testing.value && apiKey.value.trim().length > 0 && !!provider.value)

let closeTimer: number | undefined
let confirmTimer: number | undefined

function resetTimer(): void {
  window.clearTimeout(closeTimer)
  window.clearTimeout(confirmTimer)
  closeTimer = undefined
  confirmTimer = undefined
}

watch(
  () => props.open,
  async (open) => {
    if (!open) {
      resetTimer()
      document.body.style.overflow = ''
      return
    }

    resetTimer()
    testing.value = false
    error.value = ''
    successText.value = ''
    successTone.value = 'ok'
    confirmClear.value = false
    reveal.value = false
    drafts.value = {}
    provider.value = props.saved?.provider ?? props.defaultProvider ?? props.config?.defaultProvider ?? null
    apiKey.value = props.saved?.apiKey ?? ''

    // 弹窗打开时锁住背景滚动，避免手机上滑到底层页面
    document.body.style.overflow = 'hidden'

    await nextTick()
    // 只聚焦不选中：全选会让密码框里出现一大块灰色高亮，像是渲染坏了
    keyInput.value?.focus()
  },
)

// 配置晚到（比如首次打开时还在请求）也能补上默认厂商
watch(providers, (list) => {
  if (!provider.value && list.length > 0) {
    provider.value = props.saved?.provider ?? props.defaultProvider ?? list[0].id
  }
})

onBeforeUnmount(() => {
  resetTimer()
  document.body.style.overflow = ''
})

/** 切厂商：先把当前输入收进草稿，再换上目标厂商自己的内容 */
async function selectProvider(next: LlmProviderId, event?: MouseEvent): Promise<void> {
  if (next === provider.value || testing.value) {
    return
  }

  if (provider.value) {
    drafts.value[provider.value] = apiKey.value
  }

  provider.value = next
  // 目标厂商有草稿就用草稿，没有就只在「存的就是这家」时回填，否则留空
  apiKey.value = drafts.value[next] ?? (props.saved?.provider === next ? props.saved.apiKey : '')
  error.value = ''
  successText.value = ''
  successTone.value = 'ok'
  confirmClear.value = false
  reveal.value = false

  // 鼠标点选之后把焦点交回密钥框：换完厂商多半就是要粘贴新 Key，
  // 焦点留在厂商按钮上的话，直接 ⌘V 什么也不会发生。键盘操作不走这条，免得打断 Tab。
  if (event && event.detail > 0 && !apiKey.value) {
    await nextTick()
    keyInput.value?.focus()
  }
}

async function submit(): Promise<void> {
  if (!canSubmit.value || !provider.value) {
    if (!apiKey.value.trim()) {
      error.value = '先把密钥粘贴进来'
      keyInput.value?.focus()
    }
    return
  }

  testing.value = true
  error.value = ''
  successText.value = ''
  successTone.value = 'ok'

  const settings: LlmKeySettings = { provider: provider.value, apiKey: apiKey.value.trim() }

  try {
    const result = await verifyLlmKey(settings)
    drafts.value[settings.provider] = settings.apiKey
    emit('saved', settings)
    successText.value = `已连接 ${result.providerLabel} · ${result.model}（${result.latencyMs}ms）`
    testing.value = false
    // 成功态停一下再关，让用户看到「真的通了」
    closeTimer = window.setTimeout(() => emit('close'), 900)
  } catch (caught) {
    testing.value = false
    error.value = caught instanceof Error ? caught.message : '测试失败，请再试一次'
    keyInput.value?.focus()
  }
}

function requestClose(): void {
  if (testing.value) {
    return
  }
  resetTimer()
  confirmClear.value = false
  emit('close')
}

/** 清除：第一下只变成确认态，用户看得到「接下来会发生什么」 */
function requestClear(): void {
  if (!confirmClear.value) {
    confirmClear.value = true
    window.clearTimeout(confirmTimer)
    confirmTimer = window.setTimeout(() => {
      confirmClear.value = false
    }, 3000)
    return
  }

  window.clearTimeout(confirmTimer)
  confirmClear.value = false
  emit('cleared')

  // 清完不关窗：多数人是为了换一把，留着输入框直接填
  drafts.value = {}
  apiKey.value = ''
  error.value = ''
  successTone.value = 'info'
  successText.value = '已清除这台设备保存的密钥，填一把新的就能继续用'
  keyInput.value?.focus()
}

/** 点遮罩关闭，点面板内部不关 */
function onOverlayClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) {
    requestClose()
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog">
      <div
        v-if="open"
        class="overlay"
        role="presentation"
        @click="onOverlayClick"
        @keydown.esc="requestClose"
      >
        <section
          class="panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="llm-dialog-title"
          aria-describedby="llm-dialog-desc"
          tabindex="-1"
        >
          <header class="head">
            <h2 id="llm-dialog-title">接入你自己的大模型</h2>
            <p id="llm-dialog-desc" class="sub">
              对话与纠错由你自己的模型账号生成，填一次就行。
            </p>
            <button class="close" type="button" aria-label="关闭设置" @click="requestClose">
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

          <p v-if="notice" class="notice">{{ notice }}</p>

          <div v-if="!config" class="empty">
            <p>还没读到后端的模型列表，请确认后端已启动。</p>
            <button class="btn-ghost" type="button" @click="emit('reload')">重新加载</button>
          </div>

          <template v-else>
            <div class="block">
              <p class="label">选择模型厂商</p>
              <div class="providers" role="radiogroup" aria-label="模型厂商">
                <button
                  v-for="item in providers"
                  :key="item.id"
                  class="provider"
                  :class="{ 'is-active': provider === item.id }"
                  type="button"
                  role="radio"
                  :aria-checked="provider === item.id"
                  :disabled="testing"
                  @click="selectProvider(item.id, $event)"
                >
                  <span class="radio" aria-hidden="true" />
                  <span class="provider-main">
                    <strong>{{ item.label }}</strong>
                    <small>{{ item.note }}</small>
                  </span>
                  <span class="provider-model">{{ item.model }}</span>
                </button>
              </div>
            </div>

            <div class="block">
              <label class="label" for="llm-key">API Key</label>
              <div class="key-field" :class="{ 'is-invalid': !!error }">
                <input
                  id="llm-key"
                  ref="keyInput"
                  v-model="apiKey"
                  :type="reveal ? 'text' : 'password'"
                  :placeholder="selected ? `${selected.keyPrefix}…（粘贴后点下方按钮验证）` : '粘贴你的 API Key'"
                  :aria-invalid="!!error"
                  autocomplete="off"
                  spellcheck="false"
                  @input="error = ''"
                  @keydown.enter.prevent="submit"
                />
                <button
                  class="reveal"
                  type="button"
                  :aria-label="reveal ? '隐藏密钥' : '显示密钥'"
                  :title="reveal ? '隐藏密钥' : '显示密钥'"
                  @click="reveal = !reveal"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
                    <circle cx="12" cy="12" r="3" />
                    <path v-if="!reveal" d="M4 20 20 4" />
                  </svg>
                </button>
              </div>
              <!-- 已保存时给出明确状态条，清除入口就在这里，不用去角落里找 -->
              <div v-if="hasSaved" class="saved-bar" :class="{ 'is-inactive': !savedInUse }">
                <span class="saved-dot" aria-hidden="true" />
                <span class="saved-text">
                  已保存 <strong>{{ savedLabel }}</strong> · {{ savedMask }}
                  <span v-if="!savedInUse" class="saved-note">（未使用）</span>
                </span>
                <button
                  class="clear-btn"
                  :class="{ 'is-confirm': confirmClear }"
                  type="button"
                  :aria-label="confirmClear ? '再次点击确认清除已保存的密钥' : '清除已保存的密钥'"
                  @click="requestClear"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M4 7h16M10 7V5h4v2" />
                    <path d="M6.8 7l.7 12.1a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4L17.2 7" />
                    <path d="M10.5 11v5.5M13.5 11v5.5" />
                  </svg>
                  {{ confirmClear ? '确认清除？' : '清除' }}
                </button>
              </div>

              <p v-if="selected && (!hasSaved || !savedInUse)" class="field-hint">
                去
                <a :href="selected.keyUrl" target="_blank" rel="noopener noreferrer">
                  {{ selected.label }} 申请一个 Key ↗
                </a>
                （一般以 {{ selected.keyPrefix || '字母或数字' }} 开头）
              </p>
            </div>

            <p v-if="error" class="status status--error" role="alert">{{ error }}</p>
            <p
              v-else-if="successText"
              class="status"
              :class="successTone === 'info' ? 'status--info' : 'status--ok'"
            >
              {{ successText }}
            </p>

            <footer class="foot">
              <span class="spacer" />
              <button class="btn-ghost" type="button" :disabled="testing" @click="requestClose">
                取消
              </button>
              <button class="btn-primary" type="button" :disabled="!canSubmit" @click="submit">
                {{ testing ? '测试中…' : successText && successTone === 'ok' ? '已连接' : '测试并保存' }}
              </button>
            </footer>

            <p class="privacy">
              密钥只保存在这台设备的浏览器里；每次对话由本站后端转发给你选的厂商，不写入服务器日志。公用电脑用完记得清除。
            </p>
          </template>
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
  width: min(520px, 100%);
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

.notice {
  padding: 8px 12px;
  font-size: 12.5px;
  color: var(--color-warning);
  background: var(--color-warning-soft);
  border-radius: var(--radius-md);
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

.providers {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.provider {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 11px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.provider:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-hover);
}

.provider:disabled {
  cursor: default;
}

.provider.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.radio {
  flex: none;
  width: 15px;
  height: 15px;
  border: 1.5px solid var(--color-border-strong);
  border-radius: 50%;
  display: grid;
  place-items: center;
  transition: border-color 0.16s ease;
}

.provider.is-active .radio {
  border-color: var(--color-primary);
}

.provider.is-active .radio::after {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-primary);
}

.provider-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.35;
}

.provider-main strong {
  font-size: 13.5px;
  font-weight: 600;
}

.provider-main small {
  font-size: 11.5px;
  color: var(--color-text-muted);
}

.provider-model {
  margin-left: auto;
  flex: none;
  padding: 2px 7px;
  font-size: 11px;
  color: var(--color-text-faint);
  background: var(--color-surface-hover);
  border-radius: 6px;
}

.key-field {
  display: flex;
  align-items: center;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}

.key-field:focus-within {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-ring);
}

/* 校验失败：边框转红，输入框本身也淡红一点，扫一眼就知道是哪一格有问题 */
.key-field.is-invalid {
  border-color: var(--color-danger);
  background: var(--color-danger-soft);
}

.key-field.is-invalid:focus-within {
  border-color: var(--color-danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-danger) 18%, transparent);
}

.key-field input {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  border: none;
  background: transparent;
  color: var(--color-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  outline: none;
}

.key-field input::placeholder {
  color: var(--color-text-faint);
  font-family: inherit;
}

.reveal {
  flex: none;
  width: 34px;
  height: 34px;
  margin-right: 3px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text-faint);
  cursor: pointer;
}

.reveal:hover {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.reveal svg {
  width: 17px;
  height: 17px;
}

.field-hint {
  font-size: 12px;
  color: var(--color-text-faint);
}

.field-hint a {
  color: var(--color-primary);
  text-decoration: none;
}

.field-hint a:hover {
  text-decoration: underline;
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

.status--ok {
  color: var(--color-success);
  background: var(--color-primary-soft);
}

.foot {
  display: flex;
  align-items: center;
  gap: 8px;
}

.spacer {
  flex: 1;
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

.btn-primary:hover:not(:disabled) {
  opacity: 0.9;
}

.btn-primary:disabled {
  background: var(--color-primary-disabled);
  cursor: default;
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

/* 已保存状态条：一眼看到「现在用的是哪把」，清除按钮就长在这里 */
.saved-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px 7px 11px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-hover);
}

.saved-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-success);
}

.saved-text {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 12.5px;
  color: var(--color-text-muted);
}

.saved-text strong {
  font-weight: 600;
  color: var(--color-text);
}

/* 存的是别家的密钥：圆点褪色 + 文案里标「当前未使用」，避免以为已经配好 */
.saved-bar.is-inactive {
  background: var(--color-surface-sunken);
}

.saved-bar.is-inactive .saved-dot {
  background: var(--color-text-faint);
}

.saved-note {
  color: var(--color-text-faint);
  /* 宁可整个换到下一行，也别在「未使/用」中间断开 */
  white-space: nowrap;
}

.clear-btn {
  flex: none;
  margin-left: auto;
  height: 27px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 9px;
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease;
}

.clear-btn svg {
  width: 13px;
  height: 13px;
}

.clear-btn:hover {
  border-color: var(--color-danger);
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

.clear-btn.is-confirm {
  border-color: var(--color-danger);
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-weight: 600;
}

.status--info {
  color: var(--color-text-muted);
  background: var(--color-surface-hover);
}

.privacy {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--color-text-faint);
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 20px 0;
  font-size: 13px;
  color: var(--color-text-muted);
}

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
  transform: translateY(8px) scale(0.98);
  opacity: 0;
}

@media (max-width: 520px) {
  .overlay {
    align-items: flex-end;
    padding: 0;
  }

  .panel {
    width: 100%;
    max-height: 92vh;
    border-bottom: none;
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    padding: 20px 18px 18px;
  }

  /* 窄屏没地方放模型名，藏起来，选中状态靠底色和圆点表达 */
  .provider-model {
    display: none;
  }

  /* 状态条允许折行，别把「当前未使用」截掉 */
  .saved-text {
    white-space: normal;
    line-height: 1.45;
  }

  .dialog-enter-from .panel,
  .dialog-leave-to .panel {
    transform: translateY(24px);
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