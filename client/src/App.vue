<script setup lang="ts">
import { computed, ref } from 'vue'
import Avatar from '@/components/Avatar.vue'
import ChatHistory from '@/components/ChatHistory.vue'
import Recorder from '@/components/Recorder.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import type { AsrResult } from '@/services/asr.service'
import { sendMessage } from '@/services/chat.service'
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

/** 形象状态：优先反映「在思考」，其次「在听」，都没有就待机 */
const avatarStatus = computed<AvatarStatus>(() => {
  if (pending.value) {
    return 'thinking'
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
    messages.value.push(createMessage('assistant', response.reply))
  } catch (error) {
    chatError.value = error instanceof Error ? error.message : '网络异常，请稍后再试'
  } finally {
    pending.value = false
  }
}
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
          <ChatHistory :messages="messages" :interim="interimText" :pending="pending" />
        </div>

        <div class="control-bar">
          <Recorder
            :disabled="pending"
            @start="handleStart"
            @result="handleResult"
            @end="handleEnd"
            @error="handleEnd"
          />
          <p v-if="chatError" class="control-hint control-hint--error">{{ chatError }}</p>
          <p v-else class="control-hint">语音回复在模块 5 接入，当前只有文字回复</p>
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