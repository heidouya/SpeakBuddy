<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ChatMessage } from '@/types/chat'
import { DEFAULT_LANGUAGE, findLanguage, type LanguageCode } from '@/types/language'
import { splitSentences } from '@/utils/text'
import { toolStepLabel, toolStepOutcomeLabel, toolStepPhaseLabel } from '@/utils/tool-step'

/**
 * 对话字幕区。
 * 只做渲染 + 自动滚到底；播放中的消息按句高亮，与 TTS 进度联动。
 */
const props = withDefaults(
  defineProps<{
    messages: ChatMessage[]
    /** 当前练习语种，决定断句标点与空状态示例 */
    language?: LanguageCode
    /** 正在识别、尚未定稿的实时文本 */
    interim?: string
    /** 已发出请求、还在等模型回复 */
    pending?: boolean
    /** 正在朗读的消息 id，为空表示没有在播放 */
    speakingId?: string
    /** 当前朗读到第几句（从 0 开始） */
    speakingSentence?: number
  }>(),
  {
    language: DEFAULT_LANGUAGE,
    interim: '',
    pending: false,
    speakingId: undefined,
    speakingSentence: 0,
  },
)

const emit = defineEmits<{
  /** 手动重播某条 Buddy 回复 */
  replay: [message: ChatMessage]
  /** 请求某条 Buddy 回复的中文译文（懒加载） */
  translate: [message: ChatMessage]
}>()

/** 译文加载后是否展开；默认展开，再次点击收起 */
const translationOpen = ref<Record<string, boolean>>({})

function toggleTranslation(message: ChatMessage): void {
  if (message.translation) {
    translationOpen.value[message.id] = translationOpen.value[message.id] === false
    return
  }
  emit('translate', message)
}

const scroller = ref<HTMLElement | null>(null)

async function scrollToBottom(smooth = true): Promise<void> {
  await nextTick()
  const element = scroller.value
  if (element) {
    element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }
}

/**
 * 最后一条消息的长度。
 * 流式回复时消息条数不变、只有文字在长，光看 length 不会触发滚动，
 * 所以把「最近一条有多长」也算进触发条件。
 */
const tailLength = computed(() => props.messages.at(-1)?.text.length ?? 0)

/** 已经建出空助手气泡（工具轮先到）时，不再单独挂一个「正在思考」气泡，避免重复 */
const showPending = computed(() => {
  const last = props.messages.at(-1)
  return props.pending && !(last?.role === 'assistant' && last.text === '')
})

/** 工具步骤数也参与滚动触发：步骤追加时文字还没长，光看长度不会滚 */
const stepCount = computed(() =>
  props.messages.reduce((sum, message) => sum + (message.steps?.length ?? 0), 0),
)

watch(
  () => [props.messages.length, tailLength.value, stepCount.value, props.interim, props.pending, props.speakingId],
  (next, previous) => {
    // 新消息进来时平滑滚动；流式吐字时每几十毫秒一次，用平滑动画会互相叠加、看起来发飘
    const isNewMessage = !previous || next[0] !== previous[0]
    void scrollToBottom(isNewMessage)
  },
  { immediate: true },
)
</script>

<template>
  <div ref="scroller" class="chat-history">
    <p v-if="messages.length === 0 && !interim" class="empty">
      请用{{ findLanguage(props.language).label }}说点什么，比如「{{ findLanguage(props.language).example }}」
    </p>

    <div
      v-for="message in messages"
      :key="message.id"
      class="bubble"
      :class="[`bubble--${message.role}`, { 'bubble--wrapup': message.wrapup }]"
    >
      <span class="role">{{ message.wrapup ? '小结' : message.role === 'user' ? '你' : 'Buddy' }}</span>
      <p v-if="!message.text" class="text text--pending">正在处理…</p>
      <template v-else>
        <!-- 正在朗读的回复按句高亮，读完的句子恢复常色 -->
        <p v-if="speakingId === message.id" class="text text--speaking">
          <span
            v-for="(sentence, index) in splitSentences(message.text, props.language)"
            :key="index"
            class="sentence"
            :class="{ 'sentence--active': index === speakingSentence }"
          >
            {{ sentence }}{{ ' ' }}
          </span>
        </p>
        <p v-else class="text">{{ message.text }}</p>
      </template>

      <div v-if="message.steps?.length" class="steps">
        <div v-for="step in message.steps" :key="step.step" class="step">
          <span class="step-dot" :class="`step--${step.outcome}`" aria-hidden="true" />
          <span v-if="toolStepPhaseLabel(step.phase)" class="step-phase">{{ toolStepPhaseLabel(step.phase) }}</span>
          <span class="step-label">{{ toolStepLabel(step) }}</span>
          <span class="step-outcome">{{ toolStepOutcomeLabel(step.outcome) }}</span>
          <span class="step-ms">{{ step.ms }}ms</span>
        </div>
      </div>

      <p
        v-if="message.role === 'assistant' && message.translation && translationOpen[message.id] !== false"
        class="translation"
      >
        {{ message.translation }}
      </p>
      <p
        v-if="message.role === 'assistant' && message.translationError"
        class="translation-error"
      >
        {{ message.translationError }}
      </p>

      <div v-if="message.role === 'assistant' && !message.wrapup" class="bubble-actions">
        <button
          class="replay-btn"
          type="button"
          title="重新朗读"
          :aria-label="`重新朗读这条回复`"
          @click="emit('replay', message)"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M11 5 6.5 9H3v6h3.5L11 19V5z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
          </svg>
        </button>
        <button
          class="translate-btn"
          type="button"
          :disabled="message.translating"
          :title="message.translation ? '收起或展开中文译文' : '查看中文译文'"
          :aria-label="`查看这条回复的中文译文`"
          @click="toggleTranslation(message)"
        >
          {{
            message.translating
              ? '翻译中…'
              : message.translation && translationOpen[message.id] === false
                ? '译文'
                : message.translation
                  ? '收起译文'
                  : '译文'
          }}
        </button>
      </div>
    </div>

    <div v-if="interim" class="bubble bubble--user bubble--interim">
      <span class="role">你</span>
      <p class="text">{{ interim }}</p>
    </div>

    <div v-if="showPending" class="bubble bubble--assistant bubble--pending">
      <span class="role">Buddy</span>
      <p class="text">正在思考…</p>
    </div>
  </div>
</template>

<style scoped>
.chat-history {
  height: 100%;
  min-height: 180px;
  max-height: 320px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px;
}

.empty {
  margin: auto;
  color: var(--color-text-faint);
  font-size: 13px;
  text-align: center;
  max-width: 320px;
}

.bubble {
  max-width: 82%;
  padding: 10px 14px;
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 14px;
  line-height: 1.55;
  transition: background-color 0.2s ease, color 0.2s ease;
}

.bubble--user {
  align-self: flex-end;
  background: var(--color-primary-fill);
  color: var(--color-on-primary);
  border-bottom-right-radius: 4px;
}

.bubble--assistant {
  align-self: flex-start;
  background: var(--color-bubble);
  color: var(--color-text);
  border-bottom-left-radius: 4px;
}

.bubble--wrapup {
  background: var(--color-primary-soft);
  border: 1px solid transparent;
}

.bubble--interim {
  opacity: 0.55;
}

.bubble--pending {
  opacity: 0.65;
  animation: breathe 1.4s ease-in-out infinite;
}

.role {
  font-size: 11px;
  opacity: 0.72;
}

.bubble-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
}

.replay-btn,
.translate-btn {
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text-faint);
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease;
}

.replay-btn {
  width: 28px;
}

.replay-btn:hover,
.translate-btn:hover:not(:disabled) {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.replay-btn svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.translation {
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-text-muted);
  white-space: pre-wrap;
  word-break: break-word;
}

.translation-error {
  font-size: 12px;
  color: var(--color-danger);
}

.translate-btn {
  padding: 0 10px;
  font-size: 12px;
}

.translate-btn:disabled {
  cursor: default;
  opacity: 0.6;
}

.text {
  white-space: pre-wrap;
  word-break: break-word;
}

.text--pending {
  opacity: 0.65;
}

/* 工具步骤时间线：一行一条，弱化但能看清刚才 agent 做了什么 */
.steps {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 2px;
}

.step {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--color-text-muted);
}

.step-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
  background: var(--color-text-faint);
}

.step--ok .step-dot {
  background: var(--color-success);
}

.step--miss .step-dot {
  background: var(--color-warning);
}

.step--error .step-dot {
  background: var(--color-danger);
}

.step-phase {
  padding: 0 5px;
  border-radius: 5px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 10.5px;
}

.step-label {
  color: var(--color-text-muted);
}

.step-outcome {
  color: var(--color-text-faint);
}

.step-ms {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-faint);
}

.sentence {
  transition: color 0.2s ease, opacity 0.2s ease;
  opacity: 0.55;
}

.sentence--active {
  opacity: 1;
  color: var(--color-primary);
  font-weight: 600;
}

@keyframes breathe {
  0%,
  100% {
    opacity: 0.4;
  }
  50% {
    opacity: 0.8;
  }
}
</style>