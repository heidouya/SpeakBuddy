<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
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
const confirmClear = ref(false)
const keyInput = ref<HTMLInputElement | null>(null)

const providers = computed<LlmProviderOption[]>(() => props.config?.providers ?? [])
const selected = computed<LlmProviderOption | null>(
  () => providers.value.find((item) => item.id === provider.value) ?? null,
)

const canSubmit = computed(() => !testing.value && apiKey.value.trim().length > 0 && !!provider.value)

let closeTimer: number | undefined

function resetTimer(): void {
  window.clearTimeout(closeTimer)
  closeTimer = undefined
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
    confirmClear.value = false
    reveal.value = false
    provider.value = props.saved?.provider ?? props.defaultProvider ?? props.config?.defaultProvider ?? null
    apiKey.value = props.saved?.apiKey ?? ''

    // 弹窗打开时锁住背景滚动，避免手机上滑到底层页面
    document.body.style.overflow = 'hidden'

    await nextTick()
    keyInput.value?.focus()
    if (props.saved) {
      // 已有密钥时全选，方便直接粘贴覆盖
      keyInput.value?.select()
    }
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

  const settings: LlmKeySettings = { provider: provider.value, apiKey: apiKey.value.trim() }

  try {
    const result = await verifyLlmKey(settings)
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
  emit('close')
}

function clearSaved(): void {
  if (!confirmClear.value) {
    confirmClear.value = true
    return
  }
  confirmClear.value = false
  emit('cleared')
  emit('close')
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
                  @click="provider = item.id"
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
              <div class="key-field">
                <input
                  id="llm-key"
                  ref="keyInput"
                  v-model="apiKey"
                  :type="reveal ? 'text' : 'password'"
                  :placeholder="selected ? `${selected.keyPrefix}…（粘贴后点下方按钮验证）` : '粘贴你的 API Key'"
                  autocomplete="off"
                  spellcheck="false"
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
              <p v-if="selected" class="field-hint">
                还没有密钥？
                <a :href="selected.keyUrl" target="_blank" rel="noopener noreferrer">
                  去 {{ selected.label }} 申请 ↗
                </a>
                （一般以 {{ selected.keyPrefix || '字母或数字' }} 开头）
              </p>
            </div>

            <p v-if="error" class="status status--error" role="alert">{{ error }}</p>
            <p v-else-if="successText" class="status status--ok">{{ successText }}</p>

            <footer class="foot">
              <button
                v-if="saved"
                class="btn-text"
                type="button"
                :disabled="testing"
                @click="clearSaved"
              >
                {{ confirmClear ? '再点一次确认清除' : '清除已保存的 Key' }}
              </button>
              <span class="spacer" />
              <button class="btn-ghost" type="button" :disabled="testing" @click="requestClose">
                取消
              </button>
              <button class="btn-primary" type="button" :disabled="!canSubmit" @click="submit">
                {{ testing ? '测试中…' : successText ? '已连接' : '测试并保存' }}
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

.btn-text {
  padding: 0;
  border: none;
  background: none;
  font-family: inherit;
  font-size: 12px;
  color: var(--color-text-faint);
  cursor: pointer;
}

.btn-text:hover {
  color: var(--color-danger);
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