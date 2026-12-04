<script setup lang="ts">
import { computed, ref } from 'vue'
import Avatar from '@/components/Avatar.vue'
import ChatHistory from '@/components/ChatHistory.vue'
import Recorder from '@/components/Recorder.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import type { AsrResult } from '@/services/asr.service'
import { AVATAR_STATUS_TEXT, type AvatarStatus } from '@/types/avatar'
import { createMessage, type ChatMessage } from '@/types/chat'

const messages = ref<ChatMessage[]>([])
/** 实时识别中、尚未定稿的文本 */
const interimText = ref('')
const recording = ref(false)

/** 形象状态：目前只有「听」和「待机」，接模型后补 thinking / speaking */
const avatarStatus = computed<AvatarStatus>(() => (recording.value ? 'listening' : 'idle'))

function handleStart(): void {
  recording.value = true
  interimText.value = ''
}

function handleResult(result: AsrResult): void {
  if (result.isFinal) {
    messages.value.push(createMessage('user', result.transcript))
    interimText.value = ''
    return
  }
  interimText.value = result.transcript
}

function handleEnd(): void {
  recording.value = false
  interimText.value = ''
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
          <ChatHistory :messages="messages" :interim="interimText" />
        </div>

        <div class="control-bar">
          <Recorder
            @start="handleStart"
            @result="handleResult"
            @end="handleEnd"
            @error="handleEnd"
          />
          <p class="control-hint">回复功能在模块 4 接入，当前只验证识别链路</p>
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