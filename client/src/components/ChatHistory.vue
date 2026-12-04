<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { ChatMessage } from '@/types/chat'
import { DEFAULT_LANGUAGE, findLanguage, type LanguageCode } from '@/types/language'
import { splitSentences } from '@/utils/text'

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

const scroller = ref<HTMLElement | null>(null)

async function scrollToBottom(): Promise<void> {
  await nextTick()
  const element = scroller.value
  if (element) {
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  }
}

watch(() => [props.messages.length, props.interim, props.pending, props.speakingId], scrollToBottom, {
  immediate: true,
})
</script>

<template>
  <div ref="scroller" class="chat-history">
    <p v-if="messages.length === 0 && !interim" class="empty">
      说点什么开始吧，比如「{{ findLanguage(props.language).example }}」
    </p>

    <div
      v-for="message in messages"
      :key="message.id"
      class="bubble"
      :class="`bubble--${message.role}`"
    >
      <span class="role">{{ message.role === 'user' ? '你' : 'Buddy' }}</span>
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
    </div>

    <div v-if="interim" class="bubble bubble--user bubble--interim">
      <span class="role">你</span>
      <p class="text">{{ interim }}</p>
    </div>

    <div v-if="pending" class="bubble bubble--assistant bubble--pending">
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

.text {
  white-space: pre-wrap;
  word-break: break-word;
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