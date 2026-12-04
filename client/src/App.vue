<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Avatar from '@/components/Avatar.vue'
import ChatHistory from '@/components/ChatHistory.vue'
import MaterialPanel from '@/components/MaterialPanel.vue'
import Recorder from '@/components/Recorder.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import LanguageSelect from '@/components/layout/LanguageSelect.vue'
import type { AsrResult } from '@/services/asr.service'
import { sendMessage } from '@/services/chat.service'
import { clearMaterial, uploadMaterial } from '@/services/file.service'
import { translateReply } from '@/services/translate.service'
import { ttsProvider } from '@/services/tts.service'
import { AVATAR_STATUS_TEXT, type AvatarStatus } from '@/types/avatar'
import { createMessage, type ChatMessage } from '@/types/chat'
import { DEFAULT_LANGUAGE, findLanguage, type LanguageCode } from '@/types/language'
import type { MaterialState } from '@/types/material'

const messages = ref<ChatMessage[]>([])
/** 实时识别中、尚未定稿的文本 */
const interimText = ref('')
const recording = ref(false)
/** 已发请求、等待模型回复 */
const pending = ref(false)
/** 会话 id，首次对话或首次上传材料时由后端创建后回填 */
const sessionId = ref<string>()
/** 接口错误提示，展示在输入区下方 */
const chatError = ref('')

/** 学习材料：上传成功后的文件名、字符数与正文 */
const material = ref<MaterialState | null>(null)
const materialLoading = ref(false)
const materialError = ref('')

const LANGUAGE_STORAGE_KEY = 'speakbuddy:language'

/** 语种来源优先级：URL 参数（内部验证用） > 上次选择 > 默认英语 */
function resolveInitialLanguage(): LanguageCode {
  const fromQuery = new URLSearchParams(window.location.search).get('lang') ?? undefined
  const fromStorage = window.localStorage.getItem(LANGUAGE_STORAGE_KEY) ?? undefined
  return findLanguage(fromQuery ?? fromStorage ?? DEFAULT_LANGUAGE).code
}

const language = ref<LanguageCode>(resolveInitialLanguage())
const currentLanguage = computed(() => findLanguage(language.value))
/** 切换语种后的一次性提示，比如缺语音包 */
const languageNotice = ref('')

/** 提示是一次性的，几秒后自己退场，免得和录音区的说明叠在一起 */
const NOTICE_DURATION = 4500
let noticeTimer: number | undefined
watch(languageNotice, (text) => {
  window.clearTimeout(noticeTimer)
  if (!text) return
  noticeTimer = window.setTimeout(() => {
    languageNotice.value = ''
  }, NOTICE_DURATION)
})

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

/** 输入区下方那行提示只占一个位置，按优先级挑一条显示 */
const hint = computed<{ text: string; tone: 'error' | 'muted' } | null>(() => {
  if (chatError.value) return { text: chatError.value, tone: 'error' }
  if (speaking.value) return { text: '正在朗读，读完就能继续说话', tone: 'muted' }
  if (languageNotice.value) return { text: languageNotice.value, tone: 'muted' }
  return null
})

function handleStart(): void {
  recording.value = true
  interimText.value = ''
  chatError.value = ''
  languageNotice.value = ''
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
    const response = await sendMessage({
      sessionId: sessionId.value,
      text,
      language: language.value,
    })
    sessionId.value = response.sessionId

    const reply = createMessage('assistant', response.reply, language.value)
    messages.value.push(reply)
    speak(reply)
  } catch (error) {
    chatError.value = error instanceof Error ? error.message : '网络异常，请稍后再试'
  } finally {
    pending.value = false
  }
}

/** 真正发起朗读；回放也走这里，不受自动朗读开关约束 */
function play(message: ChatMessage): void {
  speakingMessageId.value = message.id
  speakingSentence.value = 0

  ttsProvider.speak(
    message.text,
    {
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
    },
    { language: language.value },
  )
}

function speak(message: ChatMessage): void {
  if (!autoSpeak.value) {
    return
  }
  play(message)
}

/** 手动重播某条回复：即使自动朗读关了也要能再听一遍 */
function replayReply(message: ChatMessage): void {
  play(message)
}

/** 点击「译文」才请求中文直译；译文只存这条消息的内存字段，不朗读不高亮 */
async function requestTranslation(message: ChatMessage): Promise<void> {
  if (message.translating || message.translation) {
    return
  }

  message.translating = true
  message.translationError = ''

  try {
    const result = await translateReply({ text: message.text, language: message.language })
    message.translation = result.translation
  } catch (error) {
    message.translationError = error instanceof Error ? error.message : '翻译失败，请稍后再试'
  } finally {
    message.translating = false
  }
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

/** 切换语种：不打断已有对话，只是接下来换语言练；先确认设备有没有对应语音包 */
async function changeLanguage(value: LanguageCode): Promise<void> {
  if (value === language.value) {
    return
  }

  stopSpeaking()
  language.value = value
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, value)

  const option = findLanguage(value)
  const available = await ttsProvider.hasVoice(value)
  if (!available) {
    languageNotice.value = autoSpeak.value
      ? `当前设备没有安装${option.label}语音包，回复只会显示文字`
      : ''
    return
  }

  languageNotice.value = `已切换到${option.label}，接下来用${option.label}练习`
}

// 离开页面时一定要停掉，否则语音会继续念
onBeforeUnmount(() => {
  window.clearTimeout(noticeTimer)
  stopSpeaking()
})

async function handleUpload(file: File): Promise<void> {
  materialLoading.value = true
  materialError.value = ''

  try {
    const result = await uploadMaterial(file, sessionId.value)
    sessionId.value = result.sessionId
    material.value = {
      fileName: result.fileName,
      text: result.text,
      charCount: result.charCount,
      truncated: result.truncated,
      language: result.language,
    }
  } catch (error) {
    materialError.value = error instanceof Error ? error.message : '上传失败，请稍后再试'
  } finally {
    materialLoading.value = false
  }
}

async function handleClearMaterial(): Promise<void> {
  materialError.value = ''

  // 还没跟后端建立会话时，材料只存在前端，直接清掉即可
  if (!sessionId.value) {
    material.value = null
    return
  }

  try {
    await clearMaterial(sessionId.value)
    material.value = null
  } catch (error) {
    materialError.value = error instanceof Error ? error.message : '清空失败，请稍后再试'
  }
}
</script>

<template>
  <div class="app">
    <AppHeader>
      <template #language>
        <LanguageSelect :model-value="language" @update:model-value="changeLanguage" />
      </template>

      <template #actions>
        <button
          class="sound-toggle"
          :class="{ 'is-off': !autoSpeak }"
          type="button"
          :aria-pressed="autoSpeak"
          :title="autoSpeak ? '自动朗读已开启，点击关闭' : '自动朗读已关闭，点击开启'"
          :aria-label="autoSpeak ? '关闭自动朗读' : '开启自动朗读'"
          @click="toggleAutoSpeak"
        >
          <svg
            v-if="autoSpeak"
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
          <svg
            v-else
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M11 5 6.5 9H3v6h3.5L11 19V5z" />
            <path d="M16 9.5l5 5M21 9.5l-5 5" />
          </svg>
        </button>
      </template>
    </AppHeader>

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
            :language="language"
            :interim="interimText"
            :pending="pending"
            :speaking-id="speakingMessageId"
            :speaking-sentence="speakingSentence"
            @replay="replayReply"
            @translate="requestTranslation"
          />
        </div>

        <div class="control-bar">
          <Recorder
            :disabled="pending || speaking"
            :language="language"
            @start="handleStart"
            @result="handleResult"
            @end="handleEnd"
            @error="handleEnd"
          />
          <!-- 提示位高度固定，换文案时只做淡入淡出，不顶动按钮 -->
          <div class="hint-slot">
            <Transition name="hint" mode="out-in">
              <p
                v-if="hint"
                :key="hint.text"
                class="control-hint"
                :class="{ 'control-hint--error': hint.tone === 'error' }"
              >
                {{ hint.text }}
              </p>
            </Transition>
          </div>
        </div>
      </section>

      <!-- 侧栏：学习材料 -->
      <MaterialPanel
        :material="material"
        :loading="materialLoading"
        :error="materialError"
        :practice-language="language"
        :language-label="currentLanguage.label"
        class="material-column"
        @upload="handleUpload"
        @clear="handleClearMaterial"
        @error="(message) => (materialError = message)"
      />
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

.stage {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  transition: background-color 0.2s ease, border-color 0.2s ease;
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
  background: var(--color-surface-sunken);
  padding: 14px;
  display: flex;
  transition: background-color 0.2s ease, border-color 0.2s ease;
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

.sound-toggle {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease;
}

.sound-toggle:hover {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.sound-toggle.is-off {
  color: var(--color-mark);
}

.sound-toggle svg {
  width: 19px;
  height: 19px;
}

.hint-slot {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 20px;
  text-align: center;
}

.hint-enter-active,
.hint-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.hint-enter-from {
  opacity: 0;
  transform: translateY(3px);
}

.hint-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}

.control-hint {
  font-size: 12px;
  color: var(--color-text-faint);
}

.control-hint--error {
  color: var(--color-danger);
}

@media (prefers-reduced-motion: reduce) {
  .hint-enter-active,
  .hint-leave-active {
    transition: none;
  }
}

.material-column {
  min-height: 0;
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