<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Avatar from '@/components/Avatar.vue'
import ChatHistory from '@/components/ChatHistory.vue'
import LlmSettingsDialog from '@/components/LlmSettingsDialog.vue'
import LlmSetupCard from '@/components/LlmSetupCard.vue'
import MaterialPanel from '@/components/MaterialPanel.vue'
import MetricsDialog from '@/components/MetricsDialog.vue'
import Recorder from '@/components/Recorder.vue'
import ReportPanel from '@/components/ReportPanel.vue'
import VocabPanel from '@/components/VocabPanel.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import LanguageSelect from '@/components/layout/LanguageSelect.vue'
import { useBackendHealth } from '@/composables/useBackendHealth'
import { useLlmSetup } from '@/composables/useLlmSetup'
import type { AsrResult } from '@/services/asr.service'
import { streamMessage } from '@/services/chat.service'
import { clearMaterial, uploadMaterial } from '@/services/file.service'
import { ApiError } from '@/services/http'
import { readSessionId, saveSessionId } from '@/services/session.store'
import { startScenario, requestWrapup } from '@/services/scenario.service'
import { translateReply } from '@/services/translate.service'
import { ttsProvider, type TtsHandlers, type TtsStream } from '@/services/tts.service'
import { AVATAR_STATUS_TEXT, type AvatarStatus } from '@/types/avatar'
import { createMessage, type ChatMessage } from '@/types/chat'
import { DEFAULT_LANGUAGE, findLanguage, type LanguageCode } from '@/types/language'
import type { LlmKeySettings } from '@/types/llm'
import type { MaterialState } from '@/types/material'
import type { ScenarioCard } from '@/types/scenario'

const messages = ref<ChatMessage[]>([])
/** 实时识别中、尚未定稿的文本 */
const interimText = ref('')
const recording = ref(false)
/** 已发请求、等待模型回复 */
const pending = ref(false)
/** 已经收到第一段文字，正在往上贴字；此时不再显示「正在思考」气泡 */
const streaming = ref(false)
/** 会话 id，首次对话或首次上传材料时由后端创建后回填；上次的 id 从 localStorage 恢复 */
const sessionId = ref<string | undefined>(readSessionId())
/** 生词本按会话存，id 变了要立刻落盘，刷新后还找得回来 */
watch(sessionId, (id) => {
  if (id) {
    saveSessionId(id)
  }
})
/** 接口错误提示，展示在输入区下方 */
const chatError = ref('')

/** 运行指标弹窗：只在打开时拉数据，关闭即停 */
const metricsOpen = ref(false)

/** 生词本抽屉：打开时按当前会话 id 读一次，关掉就完 */
const vocabOpen = ref(false)
/** 复盘报告抽屉：打开时按当前会话 id 读一次汇总 */
const reportOpen = ref(false)

/** 后端连通状态：形象表情、提示位、录音按钮都读这一份 */
const {
  state: backendState,
  version: backendVersion,
  check: checkBackend,
  markOffline,
} = useBackendHealth()

/** 大模型接入状态：页头按钮、首屏引导、设置弹窗共用同一份 */
const {
  config: llmConfig,
  saved: savedLlmKey,
  dialogOpen: llmDialogOpen,
  dialogNotice: llmDialogNotice,
  blocked: llmBlocked,
  loadConfig: loadLlmConfig,
  openDialog: openLlmDialog,
  closeDialog: closeLlmDialog,
  save: saveLlmKey,
  clear: clearLlmKey,
} = useLlmSetup()

/** 引导卡片主推的厂商：默认厂商优先，拿不到就第一个 */
const recommendedProvider = computed(() => {
  const list = llmConfig.value?.providers ?? []
  const defaultId = llmConfig.value?.defaultProvider
  return list.find((item) => item.id === defaultId) ?? list[0] ?? null
})

/** 页头设置按钮的 title，说清现在是「没接」还是「接了谁」 */
const llmButtonLabel = computed(() => {
  const saved = savedLlmKey.value
  if (saved) {
    const label = llmConfig.value?.providers.find((item) => item.id === saved.provider)?.label
    return label ? `已接入 ${label}，点击更换密钥` : '已保存密钥，点击查看'
  }
  if (llmConfig.value?.serverKeyConfigured) {
    return '站点已提供模型，也可以换成自己的 Key'
  }
  return '未接入模型，点击填写密钥'
})

/** 学习材料：上传成功后的文件名、字符数与正文 */
const material = ref<MaterialState | null>(null)
const materialLoading = ref(false)
const materialError = ref('')

/** 当前进行中的角色扮演情景；null 为自由对话 */
const activeScenario = ref<ScenarioCard | null>(null)
/** 情景选择弹层是否展开 */
const scenarioMenuOpen = ref(false)
/** 自定义情景描述：自由文本，非空时优先于预置卡 */
const customScenarioText = ref('')
/** 小结请求中 */
const wrapupLoading = ref(false)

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

/** 接入 / 清除模型之后的一次性提示，和语种提示共用同一个时长 */
const setupNotice = ref('')
let setupTimer: number | undefined
function showSetupNotice(text: string): void {
  setupNotice.value = text
  window.clearTimeout(setupTimer)
  setupTimer = window.setTimeout(() => {
    setupNotice.value = ''
  }, NOTICE_DURATION)
}

/** 是否自动朗读回复，用户可随时关掉 */
const autoSpeak = ref(true)
const speaking = ref(false)
const speakingMessageId = ref<string>()
const speakingSentence = ref(0)

/** 形象状态优先级：掉线 > 说话 > 思考 > 听话 > 待机。
 * 流式期间「思考」和「说话」会同时为真，说话优先——模型还在吐字时已经在出声了，
 * 这时候还挂着思考脸，人会以为卡住了。 */
const avatarStatus = computed<AvatarStatus>(() => {
  if (backendState.value === 'offline') {
    return 'offline'
  }
  if (speaking.value) {
    return 'speaking'
  }
  if (pending.value) {
    return 'thinking'
  }
  return recording.value ? 'listening' : 'idle'
})

/** 形象下方那句话：连接不上时说连接，缺密钥时说密钥，其余交给状态文案 */
const avatarCaption = computed(() => {
  if (backendState.value === 'offline') {
    return AVATAR_STATUS_TEXT.offline
  }
  if (llmBlocked.value) {
    // 只说状态不重复教程：去哪儿拿 Key、怎么填，卡片里都写了
    return '还没接入模型'
  }
  return AVATAR_STATUS_TEXT[avatarStatus.value]
})

/** 文案前面的小圆点：能开工亮绿点，连不上亮红点；正在听 / 想 / 说时靠动效表达，不加点 */
const captionDot = computed<'ready' | 'offline' | null>(() => {
  if (backendState.value === 'offline') {
    return 'offline'
  }
  if (llmBlocked.value) {
    return null
  }
  return avatarStatus.value === 'idle' ? 'ready' : null
})

/** 版本号这类给维护者看的信息藏进 title，正脸只留一句人话 */
const avatarCaptionTitle = computed(() =>
  backendState.value === 'online' ? `后端已连接 v${backendVersion.value}` : '',
)

/**
 * 密钥类错误不弹面板：说话说到一半被模态框抢走焦点太突兀。
 * 改成提示行后面挂一个按钮，点不点由用户决定。
 */
const keyIssue = ref<{ label: string; notice: string } | null>(null)

/**
 * 被限流后的冷却：服务端说等多久就等多久，期间录音按钮直接禁用。
 * 只提示不禁用的话，用户会连着点，每点一次都在同一个桶里再扣一次、再撞一次墙。
 */
const rateLimitUntil = ref(0)
const rateLimitLeft = ref(0)
/** 这次是不是把用户刚说的一句撤掉了；只影响提示文案 */
const rateLimitDropped = ref(false)
let rateLimitTimer: number | undefined

function startRateLimit(waitMs: number): void {
  const wait = Math.max(1000, waitMs)
  rateLimitUntil.value = Date.now() + wait
  rateLimitLeft.value = Math.ceil(wait / 1000)

  window.clearInterval(rateLimitTimer)
  rateLimitTimer = window.setInterval(() => {
    const left = Math.ceil((rateLimitUntil.value - Date.now()) / 1000)
    rateLimitLeft.value = Math.max(0, left)
    if (rateLimitLeft.value === 0) {
      window.clearInterval(rateLimitTimer)
      rateLimitTimer = undefined
      rateLimitUntil.value = 0
      rateLimitDropped.value = false
    }
  }, 250)
}

/** 输入区下方那行提示只占一个位置，按优先级挑一条显示 */
const hint = computed<{ text: string; tone: 'error' | 'muted'; action?: string } | null>(() => {
  if (rateLimitLeft.value > 0) {
    const prefix = rateLimitDropped.value ? '刚才那句没发出去：' : ''
    return { text: `${prefix}请求有点频繁，${rateLimitLeft.value} 秒后可以继续`, tone: 'muted' }
  }
  if (chatError.value) {
    return {
      text: chatError.value,
      tone: 'error',
      action: keyIssue.value && !llmDialogOpen.value ? keyIssue.value.label : undefined,
    }
  }
  // 掉线时形象和那一句已经说清楚了，这里不再重复一遍
  if (backendState.value === 'offline') return null
  if (speaking.value) return { text: '正在朗读，读完就能继续说话', tone: 'muted' }
  if (setupNotice.value) return { text: setupNotice.value, tone: 'muted' }
  if (languageNotice.value) return { text: languageNotice.value, tone: 'muted' }
  return null
})

/** 用户点了提示行上的「去填写」，才把面板叫出来 */
function openKeyIssue(): void {
  openLlmDialog(keyIssue.value?.notice ?? '')
}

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

/**
 * 统一的接口错误文案。
 * 密钥类错误顺手把设置面板叫出来，免得用户对着「Key 无效」发呆。
 */
function describeError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'network_error') {
      // 请求层已经确认连不上，别让形象继续笑
      markOffline()
    } else if (error.code === 'rate_limited') {
      // 不返回文案：提示位交给倒计时，它到点会自己消失，不用用户再点一次
      startRateLimit(error.retryAfterMs ?? 5000)
      return ''
    } else if (error.code === 'llm_key_missing') {
      keyIssue.value = { label: '去填写', notice: '还没有填写密钥，填好就能开始练习' }
    } else if (error.code === 'llm_key_invalid' || error.code === 'llm_key_malformed') {
      keyIssue.value = { label: '重新填写', notice: '这把密钥被厂商拒绝了，请检查是否复制完整、是否已经过期' }
    } else if (error.code === 'llm_server_key_invalid') {
      keyIssue.value = { label: '换成我的 Key', notice: '站点自带的密钥失效了，可以先填一个自己的继续练' }
    }
  }
  return error instanceof Error ? error.message : fallback
}

function handleLlmSaved(settings: LlmKeySettings): void {
  saveLlmKey(settings)
  chatError.value = ''
  keyIssue.value = null
  showSetupNotice('已接入，按住按钮就能开始练习了')
}

function handleLlmCleared(): void {
  clearLlmKey()
  chatError.value = ''
  showSetupNotice('已清除本机保存的密钥')
}

/**
 * 朗读一条消息时统一挂的回调：自动朗读与手动重播共用，
 * 区别只在文本是「边收边喂」还是「一次性给定」。
 */
function speechHandlers(): TtsHandlers {
  return {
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
  }
}

/** 正在边收边念的那一段；重播或打断时先停掉它 */
let liveSpeech: TtsStream | null = null

function stopSpeaking(): void {
  liveSpeech = null
  ttsProvider.stop()
  speaking.value = false
  speakingMessageId.value = undefined
}

async function requestReply(text: string): Promise<void> {
  pending.value = true
  streaming.value = false
  chatError.value = ''
  stopSpeaking()

  // 用 ref 而不是普通变量：回复是在流式回调里建出来的，
  // 普通 let 变量在 await 之后会被 TS 判成永远是 null
  const replyMessage = ref<ChatMessage | null>(null)

  try {
    const result = await streamMessage(
      {
        sessionId: sessionId.value,
        text,
        language: language.value,
      },
      {
        onSession: (id) => {
          sessionId.value = id
        },
        onTool: (step) => {
          // 工具轮可能在第一段文字之前就发生：先把助手气泡建出来挂步骤，
          // 否则过程态要等模型开口才看得到
          if (!replyMessage.value) {
            replyMessage.value = createMessage('assistant', '', language.value)
            replyMessage.value.steps = []
            messages.value.push(replyMessage.value)
          }
          replyMessage.value.steps?.push(step)
        },
        onDelta: (delta) => {
          streaming.value = true
          if (!replyMessage.value) {
            replyMessage.value = createMessage('assistant', delta, language.value)
            messages.value.push(replyMessage.value)
            // 第一段字一到就开始念：开口时间取决于第一句什么时候成型，
            // 不用等整段回复到齐
            if (autoSpeak.value) {
              speakingMessageId.value = replyMessage.value.id
              speakingSentence.value = 0
              liveSpeech = ttsProvider.startStream(speechHandlers(), { language: language.value })
            }
          } else {
            replyMessage.value.text += delta
          }
          liveSpeech?.append(delta)
        },
      },
    )

    const message = replyMessage.value
    if (message) {
      // 以服务端给的完整文本为准：它去掉了首尾空白，也是写进会话历史的那份
      message.text = result.reply
      liveSpeech?.end()
      liveSpeech = null
    }

    console.debug(
      `[stream] 首字 ${result.firstTokenMs}ms，整段 ${result.totalMs}ms，${result.reply.length} 字符`,
    )
  } catch (error) {
    // 收了一半就断的回复不进上下文，界面上也一并撤掉：
    // 让「看得见的助手消息」始终等于「服务端记下的那条」，下一轮才不会被幽灵消息带偏
    stopSpeaking()
    const message = replyMessage.value
    if (message) {
      messages.value = messages.value.filter((item) => item.id !== message.id)
    }

    // 被限流挡在门外时，这句话根本没到服务端：气泡也撤掉，否则屏幕上有一句、
    // 上下文里没有，下一轮模型会像没听见一样
    if (error instanceof ApiError && error.code === 'rate_limited') {
      const last = messages.value[messages.value.length - 1]
      if (last?.role === 'user' && last.text === text) {
        messages.value = messages.value.slice(0, -1)
        rateLimitDropped.value = true
      }
    }

    chatError.value = describeError(error, '网络异常，请稍后再试')
  } finally {
    streaming.value = false
    pending.value = false
  }
}

/** 朗读一条已经在手上的完整回复；手动重播也走这里，不受自动朗读开关约束 */
function play(message: ChatMessage): void {
  stopSpeaking()
  speakingMessageId.value = message.id
  speakingSentence.value = 0

  ttsProvider.speak(message.text, speechHandlers(), { language: language.value })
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
    message.translationError = describeError(error, '翻译失败，请稍后再试')
  } finally {
    message.translating = false
  }
}

/** 情景选择列表：topic 发给后端做关键词匹配，label 是界面文案；free 回到自由对话 */
const scenarioOptions = [
  { topic: '', label: '自由对话', free: true },
  { topic: 'coffee cafe', label: '点咖啡', free: false },
  { topic: 'directions', label: '问路', free: false },
  { topic: 'interview job', label: '面试', free: false },
  { topic: 'shopping clothes', label: '买衣服', free: false },
  { topic: 'small talk weekend', label: '日常闲聊', free: false },
]

/** 选择一个情景：后端把情景卡挂到当前会话，后续回复按对手角色推进 */
async function chooseScenario(topic: string, free = false): Promise<void> {
  scenarioMenuOpen.value = false
  try {
    const result = await startScenario({ topic, free })
    activeScenario.value = result.scenario
  } catch (error) {
    chatError.value = describeError(error, '情景开启失败，请稍后再试')
  }
}

/** 用自己写的描述开一个自定义情景；描述为空时不开 */
async function chooseCustomScenario(): Promise<void> {
  const custom = customScenarioText.value.trim()
  if (!custom) {
    return
  }
  scenarioMenuOpen.value = false
  try {
    const result = await startScenario({ custom })
    activeScenario.value = result.scenario
  } catch (error) {
    chatError.value = describeError(error, '情景开启失败，请稍后再试')
  }
}

/** 生成一段本轮练习小结，作为单独一条消息挂在历史末尾；不写回会话上下文 */
async function handleWrapup(): Promise<void> {
  if (wrapupLoading.value) {
    return
  }
  wrapupLoading.value = true
  try {
    const result = await requestWrapup(language.value)
    const message = createMessage('assistant', result.summary, language.value)
    message.wrapup = true
    messages.value.push(message)
  } catch (error) {
    chatError.value = describeError(error, '小结生成失败，请稍后再试')
  } finally {
    wrapupLoading.value = false
  }
}

function toggleAutoSpeak(): void {
  autoSpeak.value = !autoSpeak.value
  if (!autoSpeak.value) {
    stopSpeaking()
  }
}

/** 切换语种：不打断已有对话，只是接下来换语言练；页头的选择器已经写明语种，成功不再提示 */
async function changeLanguage(value: LanguageCode): Promise<void> {
  if (value === language.value) {
    return
  }

  stopSpeaking()
  language.value = value
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, value)

  // 只有「设备没有对应语音包」这种用户看不出来的情况才提示
  const option = findLanguage(value)
  const available = await ttsProvider.hasVoice(value)
  languageNotice.value =
    !available && autoSpeak.value
      ? `当前设备没有安装${option.label}语音包，回复只会显示文字`
      : ''
}

// 离开页面时一定要停掉，否则语音会继续念
onBeforeUnmount(() => {
  window.clearTimeout(noticeTimer)
  window.clearTimeout(setupTimer)
  window.clearInterval(rateLimitTimer)
  stopSpeaking()
})

onMounted(async () => {
  // 缺密钥时不再自动弹面板：引导卡片已经把「去哪儿拿 Key、怎么填」讲完了，
  // 弹窗盖在卡片上纯属多此一举，等用户点「填写 API Key」再开
  await loadLlmConfig()

  // ?metrics=1 直接打开运行指标：截图或远程演示时省得指哪个图标
  if (new URLSearchParams(window.location.search).has('metrics')) {
    metricsOpen.value = true
  }
})

/** 连上之后再补一次配置：首次打开时后端没起来，配置是空的那就永远拿不到厂商列表 */
watch(backendState, (state) => {
  if (state === 'online' && !llmConfig.value) {
    void loadLlmConfig()
  }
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
          class="settings-toggle"
          :class="{ 'needs-setup': llmBlocked || keyIssue }"
          type="button"
          :title="llmButtonLabel"
          :aria-label="llmButtonLabel"
          @click="openLlmDialog()"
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
            <path d="M4 7h9M18.5 7H20M4 17h2M11.5 17H20" />
            <circle cx="15.5" cy="7" r="2.4" />
            <circle cx="8.5" cy="17" r="2.4" />
          </svg>
        </button>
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
        <div class="scenario-menu">
          <button
            class="scenario-toggle"
            type="button"
            title="选择情景角色扮演"
            aria-label="选择情景角色扮演"
            :aria-expanded="scenarioMenuOpen"
            @click="scenarioMenuOpen = !scenarioMenuOpen"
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
              <path d="M17 8a5 5 0 1 1-10 0" />
              <path d="M12 3v5" />
              <path d="M3 20h18" />
              <path d="M5 20a7 7 0 0 1 14 0" />
            </svg>
          </button>
          <div v-if="scenarioMenuOpen" class="scenario-popover">
            <ul class="scenario-list" role="listbox">
              <li v-for="card in scenarioOptions" :key="card.topic">
                <button type="button" class="scenario-option" @click="chooseScenario(card.topic, card.free)">
                  {{ card.label }}
                </button>
              </li>
            </ul>
            <div class="scenario-custom">
              <textarea
                v-model="customScenarioText"
                class="scenario-custom-input"
                rows="2"
                maxlength="200"
                placeholder="自己写一个情景，例如：和房东商量房租优惠"
                aria-label="自定义情景描述"
              ></textarea>
              <button
                type="button"
                class="scenario-custom-submit"
                :disabled="!customScenarioText.trim()"
                @click="chooseCustomScenario"
              >
                用这个情景
              </button>
            </div>
          </div>
        </div>
        <button
          class="vocab-toggle"
          type="button"
          title="查看生词本"
          aria-label="查看生词本"
          @click="vocabOpen = true"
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
            <path d="M5 4.8A2.8 2.8 0 0 1 7.8 2H19v18H7.8A2.8 2.8 0 0 1 5 17.2V4.8z" />
            <path d="M5 17.2A2.8 2.8 0 0 1 7.8 20H19" />
            <path d="M9 7h6" />
          </svg>
        </button>
        <button
          class="vocab-toggle"
          type="button"
          title="查看练习复盘"
          aria-label="查看练习复盘"
          @click="reportOpen = true"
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
            <path d="M4 20V10" />
            <path d="M10 20V4" />
            <path d="M16 20v-7" />
            <path d="M22 20H2" />
          </svg>
        </button>
        <button
          class="metrics-toggle"
          type="button"
          title="查看运行指标"
          aria-label="查看运行指标"
          @click="metricsOpen = true"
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
            <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
          </svg>
        </button>
      </template>
    </AppHeader>

    <main class="workspace">
      <!-- 主舞台：形象 + 字幕 + 录音 -->
      <section class="stage">
        <div class="avatar-area">
          <Avatar :status="avatarStatus" />
          <p class="avatar-caption" :title="avatarCaptionTitle">
            <span
              v-if="captionDot"
              class="caption-dot"
              :class="`caption-dot--${captionDot}`"
              aria-hidden="true"
            />
            <span>{{ avatarCaption }}</span>
          </p>
          <p v-if="activeScenario" class="scenario-badge">{{ activeScenario.title }}</p>
          <!-- 掉线时按钮就在哭脸底下，不用让人去右上角找 -->
          <button
            v-if="backendState === 'offline'"
            class="retry-button"
            type="button"
            @click="checkBackend()"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M20 11a8 8 0 1 0-2.3 5.7" />
              <path d="M20 5v6h-6" />
            </svg>
            重试连接
          </button>
        </div>

        <div class="chat-area">
          <!-- 没接模型时先给引导，不让人对着按不动的麦克风猜 -->
          <LlmSetupCard
            v-if="llmBlocked"
            :option="recommendedProvider"
            @open="openLlmDialog()"
          />
          <ChatHistory
            v-else
            :messages="messages"
            :language="language"
            :interim="interimText"
            :pending="pending && !streaming"
            :speaking-id="speakingMessageId"
            :speaking-sentence="speakingSentence"
            @replay="replayReply"
            @translate="requestTranslation"
          />
        </div>

        <div class="control-bar">
          <Recorder
            :disabled="pending || speaking || llmBlocked || backendState === 'offline' || rateLimitLeft > 0"
            :language="language"
            @start="handleStart"
            @result="handleResult"
            @end="handleEnd"
            @error="handleEnd"
          />
          <button
            class="wrapup-button"
            type="button"
            :disabled="wrapupLoading || pending || messages.length === 0"
            @click="handleWrapup"
          >
            {{ wrapupLoading ? '小结中…' : '练习小结' }}
          </button>
          <!-- 提示位高度固定，换文案时只做淡入淡出，不顶动按钮 -->
          <div class="hint-slot">
            <Transition name="hint" mode="out-in">
              <p
                v-if="hint"
                :key="`${hint.text}-${hint.action ?? ''}`"
                class="control-hint"
                :class="{ 'control-hint--error': hint.tone === 'error' }"
              >
                <span>{{ hint.text }}</span>
                <button
                  v-if="hint.action"
                  class="hint-action"
                  type="button"
                  @click="openKeyIssue"
                >
                  {{ hint.action }}
                </button>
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

    <LlmSettingsDialog
      :open="llmDialogOpen"
      :config="llmConfig"
      :saved="savedLlmKey"
      :notice="llmDialogNotice"
      :default-provider="llmConfig?.defaultProvider"
      @close="closeLlmDialog"
      @saved="handleLlmSaved"
      @cleared="handleLlmCleared"
      @reload="loadLlmConfig"
    />

    <MetricsDialog :open="metricsOpen" @close="metricsOpen = false" />
    <VocabPanel :open="vocabOpen" :session-id="sessionId" @close="vocabOpen = false" />
    <ReportPanel :open="reportOpen" :session-id="sessionId" @close="reportOpen = false" />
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
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--color-text-muted);
  text-align: center;
}

/* 状态点：绿=可以开口，红=后端没响应；两侧留一点光晕，小尺寸下也能一眼分出颜色 */
.caption-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.caption-dot--ready {
  background: var(--color-success);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-success) 16%, transparent);
}

.caption-dot--offline {
  background: var(--color-danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-danger) 16%, transparent);
}

/* 掉线时的重试：紧挨着哭脸，描边按钮比链接显眼，又不抢主按钮的注意力 */
.retry-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.2s ease, color 0.2s ease, background 0.2s ease;
}

.retry-button:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.retry-button:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.retry-button svg {
  width: 15px;
  height: 15px;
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

.settings-toggle {
  position: relative;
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

.settings-toggle:hover {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.settings-toggle:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.settings-toggle svg {
  width: 19px;
  height: 19px;
}

/* 还没接模型时点一个小圆点，和「已连接」的绿色区分开 */
.settings-toggle.needs-setup::after {
  content: '';
  position: absolute;
  top: 7px;
  right: 7px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-warning);
  box-shadow: 0 0 0 1.5px var(--color-surface);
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

.scenario-menu {
  position: relative;
  display: inline-flex;
}

.scenario-toggle {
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

.scenario-toggle:hover {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.scenario-toggle svg {
  width: 19px;
  height: 19px;
}

.scenario-popover {
  position: absolute;
  top: 40px;
  right: 0;
  z-index: 20;
  min-width: 168px;
  padding: 6px;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  box-shadow: var(--shadow-popup);
}

.scenario-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.scenario-custom {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--color-border);
}

.scenario-custom-input {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  padding: 7px 9px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-size: 13px;
}

.scenario-custom-input:focus {
  outline: none;
  border-color: var(--color-primary);
}

.scenario-custom-submit {
  align-self: flex-end;
  padding: 6px 12px;
  border: none;
  border-radius: 6px;
  background: var(--color-primary);
  color: #fff;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.scenario-custom-submit:disabled {
  opacity: 0.5;
  cursor: default;
}

.scenario-option {
  display: block;
  width: 100%;
  padding: 7px 10px;
  border: none;
  background: none;
  border-radius: 6px;
  font: inherit;
  text-align: left;
  color: var(--color-text);
  cursor: pointer;
}

.scenario-option:hover {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.scenario-badge {
  margin-top: 2px;
  padding: 1px 10px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.wrapup-button {
  height: 30px;
  padding: 0 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 13px;
  cursor: pointer;
}

.wrapup-button:hover:not(:disabled) {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.wrapup-button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.vocab-toggle {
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

.vocab-toggle:hover {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.vocab-toggle svg {
  width: 19px;
  height: 19px;
}

.metrics-toggle {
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

.metrics-toggle:hover {
  background: var(--color-surface-hover);
  color: var(--color-primary);
}

.metrics-toggle svg {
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
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 2px 6px;
}

.control-hint--error {
  color: var(--color-danger);
}

/* 密钥类错误的修复入口：跟提示同一行，字不大但能点 */
.hint-action {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.hint-action:hover {
  color: var(--color-primary);
}

.hint-action:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: 3px;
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