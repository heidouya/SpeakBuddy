<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { ChatMessage } from '@/types/chat'

/**
 * 对话字幕区。
 * 只做渲染 + 自动滚到底，不处理任何业务逻辑，方便后续接入模型回复与 TTS 状态。
 */
const props = withDefaults(
  defineProps<{
    messages: ChatMessage[]
    /** 正在识别、尚未定稿的实时文本 */
    interim?: string
    /** 已发出请求、还在等模型回复 */
    pending?: boolean
  }>(),
  { interim: '', pending: false },
)

const scroller = ref<HTMLElement | null>(null)

async function scrollToBottom(): Promise<void> {
  await nextTick()
  const element = scroller.value
  if (element) {
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  }
}

watch(() => [props.messages.length, props.interim, props.pending], scrollToBottom, {
  immediate: true,
})
</script>

<template>
  <div ref="scroller" class="chat-history">
    <p v-if="messages.length === 0 && !interim" class="empty">
      说点什么开始吧，比如「Hi, I'd like to practice ordering coffee.」
    </p>

    <div
      v-for="message in messages"
      :key="message.id"
      class="bubble"
      :class="`bubble--${message.role}`"
    >
      <span class="role">{{ message.role === 'user' ? '你' : 'Buddy' }}</span>
      <p class="text">{{ message.text }}</p>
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
  color: #a2a8ba;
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
}

.bubble--user {
  align-self: flex-end;
  background: var(--color-primary);
  color: #fff;
  border-bottom-right-radius: 4px;
}

.bubble--assistant {
  align-self: flex-start;
  background: #f1f3fb;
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