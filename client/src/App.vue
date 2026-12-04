<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import Avatar from '@/components/Avatar.vue'
import ChatHistory from '@/components/ChatHistory.vue'
import Recorder from '@/components/Recorder.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import type { AsrResult } from '@/services/asr.service'
import { sendMessage } from '@/services/chat.service'
import { ttsProvider } from '@/services/tts.service'
import { AVATAR_STATUS_TEXT, type AvatarStatus } from '@/types/avatar'
import { createMessage, type ChatMessage } from '@/types/chat'

const messages = ref<ChatMessage[]>([])
/** 实时识别中、尚未定稿的文本 */
const interimText = ref('')
const recording = ref(false)
/** 已发请求、等待模型回复 */
const pending = ref(false)
/** 会话 id，首次对话由后端创建后回填 */
const sessionId = ref<string>()
/** 接口错误提示，展示在输入区下方 */
const chatError = ref('')

/** 是否自动朗读回复，用户可随时关掉 */
const autoSpeak = ref(true)
const speaking = ref(false)
const speakingMessageId = ref<string>()
const speakingSentence = ref(0)

/** 形象状态优先级：思考 > 说话 > 听话 > 待机 */
const avatarStatus = computed<AvatarStatus>(() => {
  if (pending.value) {
    return 'thinking'
  }
  if (speaking.value) {
    return 'speaking'
  }
  return recording.value ? 'listening' : 'idle'
})

function handleStart(): void {
  recording.value = true
  interimText.value = ''
  chatError.value = ''
}

function handleResult(result: AsrResult): void {
  if (!result.isFinal) {
    interimText.value = result.transcript
    return
  }

  interimText.value = ''
  const text = result.transcript.trim()
  if (!text) {
    return
  }

  messages.value.push(createMessage('user', text))
  void requestReply(text)
}

function handleEnd(): void {
  recording.value = false
  interimText.value = ''
}

async function requestReply(text: string): Promise<void> {
  pending.value = true
  chatError.value = ''

  try {
    const response = await sendMessage({ sessionId: sessionId.value, text })
    sessionId.value = response.sessionId

    const reply = createMessage('assistant', response.reply)
    messages.value.push(reply)
    speak(reply)
  } catch (error) {
    chatError.value = error instanceof Error ? error.message : '网络异常，请稍后再试'
  } finally {
    pending.value = false
  }
}

function speak(message: ChatMessage): void {
  if (!autoSpeak.value) {
    return
  }

  speakingMessageId.value = message.id
  speakingSentence.value = 0

  ttsProvider.speak(message.text, {
    onStart: () => {
      speaking.value = true
    },
    onSentence: (index) => {
      speakingSentence.value = index
    },
    onEnd: () => {
      speaking.value = false
      speakingMessageId.value = undefined
    },
    onError: (message) => {
      speaking.value = false
      speakingMessageId.value = undefined
      chatError.value = message
    },
  })
}

function stopSpeaking(): void {
  ttsProvider.stop()
  speaking.value = false
  speakingMessageId.value = undefined
}

function toggleAutoSpeak(): void {
  autoSpeak.value = !autoSpeak.value
  if (!autoSpeak.value) {
    stopSpeaking()
  }
}

// 离开页面时一定要停掉，否则语音会继续念
onBeforeUnmount(stopSpeaking)
</script>

<template>
  <div class="app">
    <AppHeader />

    <main class="workspace">
      <!-- 主舞台：形象 + 字幕 + 录音 -->
      <section class="stage">
        <div class="avatar-area">
          <Avatar :status="avatarStatus" />
          <p class="avatar-caption">{{ AVATAR_STATUS_TEXT[avatarStatus] }}</p>
        </div>

        <div class="chat-area">
          <ChatHistory
            :messages="messages"
            :interim="interimText"
            :pending="pending"
            :speaking-id="speakingMessageId"
            :speaking-sentence="speakingSentence"
          />
        </div>

        <div class="control-bar">
          <div class="control-actions">
            <Recorder
              :disabled="pending || speaking"
              @start="handleStart"
              @result="handleResult"
              @end="handleEnd"
              @error="handleEnd"
            />
            <button
              class="speak-toggle"
              type="button"
              :class="{ 'is-off': !autoSpeak }"
              @click="toggleAutoSpeak"
            >
              {{ autoSpeak ? '自动朗读：开' : '自动朗读：关' }}
            </button>
          </div>
          <p v-if="chatError" class="control-hint control-hint--error">{{ chatError }}</p>
          <p v-else-if="speaking" class="control-hint">正在朗读，读完就能继续说话</p>
        </div>
      </section>

      <!-- 侧栏：学习材料 -->
      <aside class="material">
        <h2 class="panel-title">学习材料</h2>

        <!-- TODO 模块 6：FileUpload 组件 -->
        <div class="upload-placeholder">
          <span class="upload-icon">+</span>
          <span>上传 txt / pdf / docx</span>
        </div>

        <!-- TODO 模块 6：材料预览与清空 -->
        <div class="preview-placeholder">
          <p class="placeholder-text">解析出的材料会显示在这里</p>
        </div>

        <p class="panel-note">不上传材料也可以直接自由英文闲聊</p>
      </aside>
    </main>
  </div>
</template>

<style scoped>
.app {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.workspace {
  flex: 1;
  width: 100%;
  max-width: 1080px;
  margin: 0 auto;
  padding: 24px 20px 32px;
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(260px, 1fr);
  gap: 20px;
  align-items: stretch;
}

.stage,
.material {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  padding: 24px;
}

.stage {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.avatar-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding-top: 4px;
}

.avatar-caption {
  font-size: 13px;
  color: var(--color-text-muted);
}

.chat-area {
  flex: 1;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: #fbfcff;
  padding: 14px;
  display: flex;
}

.chat-area > * {
  width: 100%;
}

.control-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.control-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: center;
}

.speak-toggle {
  border: 1px solid var(--color-border);
  background: transparent;
  border-radius: 999px;
  padding: 8px 14px;
  font-size: 12px;
  color: var(--color-text-muted);
  cursor: pointer;
  transition: border-color 0.2s ease, color 0.2s ease;
}

.speak-toggle:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.speak-toggle.is-off {
  color: #b6bccd;
  border-style: dashed;
}

.control-hint {
  font-size: 12px;
  color: #a2a8ba;
}

.control-hint--error {
  color: var(--color-danger);
}

.material {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.panel-title {
  font-size: 15px;
  font-weight: 600;
}

.upload-placeholder {
  border: 1.5px dashed #ccd4ee;
  border-radius: var(--radius-md);
  padding: 22px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: var(--color-text-muted);
  font-size: 13px;
  background: #fbfcff;
}

.upload-icon {
  font-size: 20px;
  line-height: 1;
  color: var(--color-primary);
}

.preview-placeholder {
  flex: 1;
  min-height: 140px;
  border-radius: var(--radius-md);
  background: #f6f7fb;
  display: grid;
  place-items: center;
  padding: 16px;
}

.placeholder-text {
  color: #a2a8ba;
  font-size: 13px;
}

.panel-note {
  font-size: 12px;
  color: var(--color-text-muted);
}

@media (max-width: 860px) {
  .workspace {
    grid-template-columns: minmax(0, 1fr);
  }

  .chat-area {
    min-height: 140px;
  }
}
</style>