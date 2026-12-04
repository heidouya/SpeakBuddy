<script setup lang="ts">
import { computed } from 'vue'
import { LANGUAGES, type LanguageCode } from '@/types/language'

/**
 * 语种选择器。
 *
 * 只展示已对外开放的语种；内部验证用的语种通过 ?lang= 参数进入，
 * 此时把当前语种补进列表，避免下拉框显示成空白。
 * 用原生 select，键盘操作和无障碍直接可用。
 */
const props = defineProps<{
  modelValue: LanguageCode
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: LanguageCode): void
}>()

const options = computed(() => {
  const released = LANGUAGES.filter((item) => item.released)
  const current = LANGUAGES.find((item) => item.code === props.modelValue)
  if (current && !current.released) {
    return [...released, current]
  }
  return released
})

function onChange(event: Event): void {
  emit('update:modelValue', (event.target as HTMLSelectElement).value as LanguageCode)
}
</script>

<template>
  <label class="language-select" title="切换练习语言">
    <span class="globe" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M3.5 12h17M12 3.5c2.2 2.4 3.3 5.3 3.3 8.5s-1.1 6.1-3.3 8.5c-2.2-2.4-3.3-5.3-3.3-8.5S9.8 5.9 12 3.5z" />
      </svg>
    </span>
    <select :value="props.modelValue" aria-label="练习语言" @change="onChange">
      <option v-for="option in options" :key="option.code" :value="option.code">
        {{ option.nativeName }}
      </option>
    </select>
    <span class="chevron" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="m7 10 5 5 5-5" />
      </svg>
    </span>
  </label>
</template>

<style scoped>
.language-select {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 8px 0 9px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text-muted);
  cursor: pointer;
  transition: border-color 0.2s ease, color 0.2s ease;
}

.language-select:hover,
.language-select:focus-within {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.globe,
.chevron {
  display: inline-flex;
  width: 15px;
  height: 15px;
  flex: none;
}

.globe svg,
.chevron svg {
  width: 100%;
  height: 100%;
}

.chevron {
  width: 13px;
  height: 13px;
  opacity: 0.7;
}

select {
  appearance: none;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 12px;
  color: var(--color-text);
  cursor: pointer;
  padding: 0;
  outline: none;
}

select:focus-visible {
  outline: none;
}
</style>