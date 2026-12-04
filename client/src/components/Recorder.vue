<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { asrProvider, type AsrResult } from '@/services/asr.service'
import { DEFAULT_LANGUAGE, findLanguage, type LanguageCode } from '@/types/language'

/**
 * 录音按钮组件。
 *
 * 只负责「开始/停止录音 + 把识别结果抛出去」，不认识对话、不认识后端。
 * ASR 具体实现来自 asr.service，换第三方语音服务时本组件不用动。
 */
const props = withDefaults(
  defineProps<{
    /** 外部原因（比如正在播放语音）需要禁用按钮时传 true */
    disabled?: boolean
    /** 当前要识别的语种，由上层语言选择决定 */
    language?: LanguageCode
  }>(),
  { disabled: false, language: DEFAULT_LANGUAGE },
)

const emit = defineEmits<{
  /** 麦克风真正开始收音 */
  (event: 'start'): void
  /** 识别结果，可能多次回调：isFinal=false 是实时片段 */
  (event: 'result', payload: AsrResult): void
  /** 录音结束（手动停止或浏览器自动停止） */
  (event: 'end'): void
  /** 出错提示，文案已中文化 */
  (event: 'error', message: string): void
}>()

const recording = ref(false)
const errorHint = ref('')
const supported = asrProvider.supported

function handleStart(): void {
  errorHint.value = ''
  const started = asrProvider.start(
    {
      onStart: () => {
        recording.value = true
        emit('start')
      },
      onResult: (result) => emit('result', result),
      onError: (message) => emit('error', message),
      onEnd: () => {
        recording.value = false
        emit('end')
      },
    },
    { language: props.language },
  )

  if (!started) {
    recording.value = false
  }
}

function stop(): void {
  asrProvider.stop()
}

function toggle(): void {
  if (recording.value) {
    stop()
  } else {
    handleStart()
  }
}

// 组件卸载时一定要 abort，否则麦克风可能一直被占用
onBeforeUnmount(() => asrProvider.abort())
</script>

<template>
  <div class="recorder">
    <button
      class="record-button"
      :class="{ 'is-recording': recording }"
      type="button"
      :disabled="props.disabled || !supported"
      :aria-pressed="recording"
      @click="toggle"
    >
      <span class="mic" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke-linecap="round" />
        </svg>
      </span>
      {{ recording ? '停止录音' : '开始对话' }}
    </button>

    <p v-if="!supported" class="hint hint--error">当前浏览器不支持语音识别，请使用 Chrome 或 Edge</p>
    <p v-else-if="errorHint" class="hint hint--error">{{ errorHint }}</p>
    <p v-else class="hint">
      {{
        recording
          ? '正在听你说，说完点「停止录音」'
          : `点击后说${findLanguage(props.language).label}，识别结果会显示在左侧`
      }}
    </p>
  </div>
</template>

<style scoped>
.recorder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.record-button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 160px;
  justify-content: center;
  padding: 12px 28px;
  border: none;
  border-radius: 999px;
  background: var(--color-primary-fill);
  color: var(--color-on-primary);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 8px 20px rgba(79, 110, 247, 0.28);
  transition: transform 0.15s ease, box-shadow 0.2s ease, background 0.2s ease;
}

.record-button:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 12px 24px rgba(79, 110, 247, 0.34);
}

.record-button:disabled {
  background: var(--color-primary-disabled);
  box-shadow: none;
  cursor: not-allowed;
}

.record-button.is-recording {
  background: var(--color-danger);
  box-shadow: 0 0 0 0 rgba(240, 68, 56, 0.5);
  animation: pulse-ring 1.6s ease-out infinite;
}

.mic {
  display: inline-flex;
  width: 18px;
  height: 18px;
}

.mic svg {
  width: 100%;
  height: 100%;
}

.hint {
  font-size: 12px;
  color: var(--color-text-muted);
}

.hint--error {
  color: var(--color-danger);
}

@keyframes pulse-ring {
  0% {
    box-shadow: 0 0 0 0 rgba(240, 68, 56, 0.45);
  }
  70% {
    box-shadow: 0 0 0 14px rgba(240, 68, 56, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(240, 68, 56, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .record-button.is-recording {
    animation: none;
  }
}
</style>