<script setup lang="ts">
import { computed } from 'vue'
import FileUpload from './FileUpload.vue'
import {
  isMaterialLanguageMismatch,
  MATERIAL_LANGUAGE_LABEL,
  type MaterialState,
} from '@/types/material'
import type { LanguageCode } from '@/types/language'

/**
 * 学习材料面板：无材料时显示上传区，有材料时显示预览与清空入口。
 * 自身不发请求，全部通过事件交给上层，保持组件无状态。
 */
const props = withDefaults(
  defineProps<{
    material?: MaterialState | null
    loading?: boolean
    error?: string
    /** 当前练习语种，用于判断材料是否跨语言 */
    practiceLanguage?: LanguageCode
    /** 当前练习语种的中文名，用于空状态文案 */
    languageLabel?: string
  }>(),
  {
    material: null,
    loading: false,
    error: '',
    practiceLanguage: 'en',
    languageLabel: '英语',
  },
)

const emit = defineEmits<{
  (event: 'upload', file: File): void
  (event: 'clear'): void
  (event: 'error', message: string): void
}>()

const PREVIEW_LIMIT = 1200

/** 材料与练习语种跨体系时的提示，比如中文材料配日语练习 */
const crossLanguageNote = computed(() => {
  const material = props.material
  if (!material || !isMaterialLanguageMismatch(material.language, props.practiceLanguage)) {
    return ''
  }
  return `材料是${MATERIAL_LANGUAGE_LABEL[material.language]}，会按${props.languageLabel}讲解和练习`
})

function preview(text: string): string {
  return text.length > PREVIEW_LIMIT ? `${text.slice(0, PREVIEW_LIMIT)}\n…` : text
}
</script>

<template>
  <aside class="material">
    <div class="panel-head">
      <h2 class="panel-title">学习材料</h2>
      <span v-if="props.material" class="char-count">{{ props.material.charCount }} 字符</span>
    </div>

    <p v-if="props.error" class="panel-error">{{ props.error }}</p>

    <template v-if="props.material">
      <div class="file-row">
        <span class="file-name" :title="props.material.fileName">{{ props.material.fileName }}</span>
        <button class="clear-button" type="button" @click="emit('clear')">清空</button>
      </div>

      <p v-if="props.material.truncated" class="truncated-note">
        文档较长，只保留了前 20000 字符用于对话
      </p>

      <p v-if="crossLanguageNote" class="cross-language-note">{{ crossLanguageNote }}</p>

      <div class="preview">
        <pre>{{ preview(props.material.text) }}</pre>
      </div>

      <FileUpload :disabled="props.loading" @select="(file) => emit('upload', file)" @error="(message) => emit('error', message)" />
    </template>

    <template v-else>
      <FileUpload
        :disabled="props.loading"
        @select="(file) => emit('upload', file)"
        @error="(message) => emit('error', message)"
      />
      <p class="panel-note">不上传材料也可以直接自由{{ props.languageLabel }}闲聊</p>
    </template>
  </aside>
</template>

<style scoped>
.material {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.panel-title {
  font-size: 15px;
  font-weight: 600;
}

.char-count {
  font-size: 12px;
  color: var(--color-text-muted);
}

.panel-error {
  font-size: 12px;
  color: var(--color-danger);
  background: var(--color-danger-soft);
  border-radius: 8px;
  padding: 8px 10px;
}

.file-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.file-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.clear-button {
  flex: none;
  border: 1px solid var(--color-border);
  background: transparent;
  border-radius: 8px;
  padding: 4px 10px;
  font-size: 12px;
  color: var(--color-text-muted);
  cursor: pointer;
  transition: border-color 0.2s ease, color 0.2s ease;
}

.clear-button:hover {
  border-color: var(--color-danger);
  color: var(--color-danger);
}

.truncated-note {
  font-size: 12px;
  color: var(--color-warning);
  background: var(--color-warning-soft);
  border-radius: 8px;
  padding: 6px 10px;
}

.cross-language-note {
  font-size: 12px;
  color: var(--color-primary-strong);
  background: var(--color-primary-soft);
  border-radius: 8px;
  padding: 6px 10px;
}

.preview {
  flex: 1;
  min-height: 120px;
  max-height: 300px;
  overflow-y: auto;
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
  padding: 12px;
}

.preview pre {
  margin: 0;
  font-family: inherit;
  font-size: 12px;
  line-height: 1.7;
  color: var(--color-text-muted);
  white-space: pre-wrap;
  word-break: break-word;
}

.panel-note {
  font-size: 12px;
  color: var(--color-text-muted);
}
</style>