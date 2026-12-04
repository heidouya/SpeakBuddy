<script setup lang="ts">
import { ref } from 'vue'
import Avatar from '@/components/Avatar.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import { AVATAR_STATUS_TEXT, type AvatarStatus } from '@/types/avatar'

/**
 * 形象状态由对话流程驱动，模块 3 接入录音后会随录音/播放切换。
 * 现在固定 idle，先把组件契约跑通。
 */
const avatarStatus = ref<AvatarStatus>('idle')
</script>

<template>
  <div class="app">
    <AppHeader />

    <main class="workspace">
      <!-- 主舞台：形象 + 字幕 + 操作区 -->
      <section class="stage">
        <div class="avatar-area">
          <Avatar :status="avatarStatus" />
          <p class="avatar-caption">{{ AVATAR_STATUS_TEXT[avatarStatus] }}</p>
        </div>

        <!-- TODO 模块 5：对话字幕列表（ChatHistory / ChatMessage 组件） -->
        <div class="chat-area">
          <p class="placeholder-text">对话字幕会显示在这里</p>
        </div>

        <!-- TODO 模块 3：录音按钮（Recorder 组件） -->
        <div class="control-bar">
          <button class="record-button" type="button" disabled>开始对话</button>
          <span class="control-hint">录音功能在下一个模块接入</span>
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
  padding-top: 8px;
}

.avatar-caption {
  font-size: 13px;
  color: var(--color-text-muted);
}

.chat-area {
  flex: 1;
  min-height: 180px;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  background: #fbfcff;
  display: grid;
  place-items: center;
  padding: 16px;
}

.control-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.record-button {
  min-width: 160px;
  padding: 12px 28px;
  border: none;
  border-radius: 999px;
  background: var(--color-primary);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.2s ease, background 0.2s ease;
  box-shadow: 0 8px 20px rgba(79, 110, 247, 0.28);
}

.record-button:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 12px 24px rgba(79, 110, 247, 0.34);
}

.record-button:disabled {
  background: #c9d2f4;
  box-shadow: none;
  cursor: not-allowed;
}

.control-hint {
  font-size: 12px;
  color: var(--color-text-muted);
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