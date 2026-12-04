<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { LANGUAGES, type LanguageCode, type LanguageOption } from '@/types/language'

/**
 * 语种选择器。
 *
 * 只展示已对外开放的语种；内部验证用的语种通过 ?lang= 参数进入，
 * 此时把当前语种补进列表，避免下拉框显示成空白。
 *
 * 原生 select 的展开列表由系统绘制，改不动样式，和页头的胶囊按钮差别太大，
 * 所以换成 button + listbox 的组合，自己画面板；键盘操作按 ARIA combobox 习惯补齐：
 * 上下键 / Home / End 移动，回车或空格选中，Esc 关闭并把焦点还给按钮。
 */
const props = defineProps<{
  modelValue: LanguageCode
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: LanguageCode): void
}>()

const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const listbox = ref<HTMLElement | null>(null)
const open = ref(false)
/** 键盘高亮项；-1 表示没有高亮，只跟当前选中值有关 */
const activeIndex = ref(-1)

const options = computed<LanguageOption[]>(() => {
  const released = LANGUAGES.filter((item) => item.released)
  const current = LANGUAGES.find((item) => item.code === props.modelValue)
  if (current && !current.released) {
    return [...released, current]
  }
  return released
})

const selected = computed(
  () => options.value.find((item) => item.code === props.modelValue) ?? options.value[0],
)

function selectedIndex(): number {
  const index = options.value.findIndex((item) => item.code === props.modelValue)
  return index < 0 ? 0 : index
}

function optionId(index: number): string {
  return `language-option-${options.value[index]?.code ?? index}`
}

async function openPanel(): Promise<void> {
  if (open.value) return
  open.value = true
  activeIndex.value = selectedIndex()
  await nextTick()
  listbox.value?.focus()
  scrollActiveIntoView()
}

/** 语种多到面板出现滚动时，保证高亮项在可视区内 */
function scrollActiveIntoView(): void {
  const item = listbox.value?.querySelector<HTMLElement>('.option.is-active')
  item?.scrollIntoView({ block: 'nearest' })
}

function closePanel(restoreFocus = true): void {
  if (!open.value) return
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}

function toggle(): void {
  if (open.value) {
    closePanel()
    return
  }
  void openPanel()
}

function select(index: number): void {
  const option = options.value[index]
  closePanel()
  if (!option || option.code === props.modelValue) return
  emit('update:modelValue', option.code)
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    void openPanel()
    return
  }
  // 收起状态下直接打字母也能打开并跳到对应语种
  if (isPrintable(event)) {
    event.preventDefault()
    void openPanel().then(() => matchByFirstChar(event.key))
  }
}

function isPrintable(event: KeyboardEvent): boolean {
  return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
}

function setActive(index: number): void {
  activeIndex.value = index
  void nextTick(() => scrollActiveIntoView())
}

/** 首字母跳转：反复按同一个字母会在同首字母的语种之间轮转 */
function matchByFirstChar(char: string): void {
  const needle = char.toLowerCase()
  const total = options.value.length
  for (let step = 1; step <= total; step += 1) {
    const index = (activeIndex.value + step + total) % total
    if (options.value[index]?.nativeName.toLowerCase().startsWith(needle)) {
      setActive(index)
      return
    }
  }
}

function onListboxKeydown(event: KeyboardEvent): void {
  const last = options.value.length - 1
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      setActive(activeIndex.value >= last ? 0 : activeIndex.value + 1)
      break
    case 'ArrowUp':
      event.preventDefault()
      setActive(activeIndex.value <= 0 ? last : activeIndex.value - 1)
      break
    case 'Home':
      event.preventDefault()
      setActive(0)
      break
    case 'End':
      event.preventDefault()
      setActive(last)
      break
    case 'Enter':
    case ' ':
      event.preventDefault()
      select(activeIndex.value)
      break
    case 'Escape':
      event.preventDefault()
      closePanel()
      break
    case 'Tab':
      closePanel(false)
      break
    default:
      if (isPrintable(event)) {
        event.preventDefault()
        matchByFirstChar(event.key)
      }
  }
}

/** 点面板外面收起，但不抢焦点 */
function onPointerDown(event: PointerEvent): void {
  if (!open.value) return
  if (root.value?.contains(event.target as Node)) return
  closePanel(false)
}

onMounted(() => document.addEventListener('pointerdown', onPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown))
</script>

<template>
  <div ref="root" class="language-select">
    <button
      ref="trigger"
      type="button"
      class="trigger"
      :class="{ 'is-open': open }"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-label="`练习语言：${selected?.nativeName ?? ''}，点击切换`"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span class="globe" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.2 2.4 3.3 5.3 3.3 8.5s-1.1 6.1-3.3 8.5c-2.2-2.4-3.3-5.3-3.3-8.5S9.8 5.9 12 3.5z" />
        </svg>
      </span>
      <span class="value">{{ selected?.nativeName }}</span>
      <span class="chevron" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </span>
    </button>

    <Transition name="pop">
      <ul
        v-if="open"
        ref="listbox"
        class="panel"
        role="listbox"
        tabindex="-1"
        aria-label="选择练习语言"
        :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
        @keydown="onListboxKeydown"
      >
        <li
          v-for="(option, index) in options"
          :id="optionId(index)"
          :key="option.code"
          class="option"
          :class="{ 'is-active': index === activeIndex, 'is-selected': option.code === modelValue }"
          role="option"
          :aria-selected="option.code === modelValue"
          @click="select(index)"
          @mousemove="activeIndex = index"
        >
          <span class="option-name">{{ option.nativeName }}</span>
          <span class="option-label">{{ option.label }}</span>
          <!-- 打勾位固定占宽，避免选中行把副标题挤得和别的行对不齐 -->
          <span class="check-slot" aria-hidden="true">
            <svg
              v-if="option.code === modelValue"
              class="check"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="m5 12.5 4.5 4.5L19 7" />
            </svg>
          </span>
        </li>
      </ul>
    </Transition>
  </div>
</template>

<style scoped>
.language-select {
  position: relative;
  display: inline-flex;
}

.trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 11px 0 10px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;
}

.trigger:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-sunken);
}

.trigger.is-open {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-ring);
}

.trigger:focus-visible {
  outline: none;
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-ring);
}

.globe,
.chevron {
  display: inline-flex;
  flex: none;
  color: var(--color-text-muted);
  transition: color 0.18s ease, transform 0.18s ease;
}

.globe {
  width: 15px;
  height: 15px;
}

.chevron {
  width: 13px;
  height: 13px;
  opacity: 0.75;
}

.is-open .globe {
  color: var(--color-primary);
}

.is-open .chevron {
  transform: rotate(180deg);
}

.globe svg,
.chevron svg {
  width: 100%;
  height: 100%;
}

.value {
  min-width: 0;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1;
  white-space: nowrap;
}

.panel {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 30;
  width: max-content;
  min-width: max(100%, 172px);
  max-width: 260px;
  max-height: 280px;
  margin: 0;
  padding: 6px;
  overflow-y: auto;
  list-style: none;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-popover-border);
  border-radius: 12px;
  box-shadow: var(--shadow-popup);
}

.panel:focus {
  outline: none;
}

.option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
  color: var(--color-text);
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.option.is-active {
  background: var(--color-primary-soft);
}

.option.is-selected {
  color: var(--color-primary);
  font-weight: 600;
}

.option.is-selected.is-active {
  background: var(--color-primary-soft);
}

.option-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.option-label {
  margin-left: auto;
  flex: none;
  font-size: 12px;
  font-weight: 400;
  color: var(--color-text-muted);
}

.check-slot {
  display: inline-flex;
  flex: none;
  width: 14px;
  height: 14px;
}

.check {
  width: 14px;
  height: 14px;
  color: var(--color-primary);
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .panel,
  .trigger,
  .globe,
  .chevron {
    transition: none;
  }
}
</style>