<script setup lang="ts">
import { ref } from 'vue'
import { ALLOWED_EXTENSIONS, MAX_UPLOAD_SIZE } from '@/types/material'

/**
 * 文件选择组件：只管「选文件」，校验通过就 emit 出去。
 * 上传请求、解析结果展示都由上层处理，方便复用到别处。
 */
const props = withDefaults(
  defineProps<{
    /** 上传中或其它原因禁用 */
    disabled?: boolean
  }>(),
  { disabled: false },
)

const emit = defineEmits<{
  (event: 'select', file: File): void
  (event: 'error', message: string): void
}>()

const dragging = ref(false)
const inputRef = ref<HTMLInputElement | null>(null)

const ACCEPT = ALLOWED_EXTENSIONS.join(',')

function openPicker(): void {
  if (props.disabled) {
    return
  }
  inputRef.value?.click()
}

function validate(file: File): string | null {
  const lowerName = file.name.toLowerCase()
  const matched = ALLOWED_EXTENSIONS.some((extension) => lowerName.endsWith(extension))
  if (!matched) {
    return `只支持 ${ALLOWED_EXTENSIONS.join(' / ')} 文件`
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    return '文件不能超过 5MB'
  }
  if (file.size === 0) {
    return '文件是空的'
  }
  return null
}

function handleFile(file: File | undefined): void {
  if (!file) {
    return
  }
  const message = validate(file)
  if (message) {
    emit('error', message)
    return
  }
  emit('select', file)
}

function onInputChange(event: Event): void {
  const input = event.target as HTMLInputElement
  handleFile(input.files?.[0])
  // 清空 value，保证同一个文件可以再次选择
  input.value = ''
}

function onDrop(event: DragEvent): void {
  dragging.value = false
  if (props.disabled) {
    return
  }
  handleFile(event.dataTransfer?.files?.[0])
}

function onDragOver(): void {
  if (!props.disabled) {
    dragging.value = true
  }
}

function onDragLeave(): void {
  dragging.value = false
}
</script>

<template>
  <div
    class="file-upload"
    :class="{ 'is-dragging': dragging, 'is-disabled': props.disabled }"
    role="button"
    tabindex="0"
    :aria-disabled="props.disabled"
    @click="openPicker"
    @keydown.enter.prevent="openPicker"
    @keydown.space.prevent="openPicker"
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <span class="upload-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
        <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
        <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      </svg>
    </span>
    <p class="title">{{ props.disabled ? '正在解析…' : '点击或拖拽文件到这里' }}</p>
    <p class="hint">支持 txt / pdf / docx，单文件 5MB 内</p>

    <input
      ref="inputRef"
      class="hidden-input"
      type="file"
      :accept="ACCEPT"
      :disabled="props.disabled"
      @change="onInputChange"
    />
  </div>
</template>

<style scoped>
.file-upload {
  border: 1.5px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  padding: 22px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
  background: var(--color-surface-sunken);
  color: var(--color-text-muted);
  cursor: pointer;
  transition: border-color 0.2s ease, background 0.2s ease;
}

.file-upload:hover,
.file-upload:focus-visible {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  outline: none;
}

.file-upload.is-dragging {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.file-upload.is-disabled {
  cursor: progress;
  opacity: 0.75;
}

.upload-icon {
  display: inline-flex;
  width: 22px;
  height: 22px;
  color: var(--color-primary);
}

.upload-icon svg {
  width: 100%;
  height: 100%;
}

.title {
  font-size: 13px;
  color: var(--color-text);
}

.hint {
  font-size: 12px;
  color: var(--color-text-faint);
}

.hidden-input {
  display: none;
}
</style>