<script setup lang="ts">
import type { LlmProviderOption } from '@/types/llm'

/**
 * 首屏引导卡片。
 * 站点没有自带密钥、访客也没填时，用这块地方说清「为什么需要 Key」和「怎么拿到」，
 * 而不是让人先对着一个按不动的录音按钮猜。
 */
const props = defineProps<{
  /** 推荐的厂商，用来渲染申请入口的文案与链接 */
  option: LlmProviderOption | null
}>()

const emit = defineEmits<{
  open: []
}>()
</script>

<template>
  <section class="setup-card">
    <span class="badge" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M14.5 4.5a4.2 4.2 0 0 1 5 5L10 19l-5.5 1.5L6 15 14.5 4.5Z" />
        <path d="M13 6.5 17.5 11" />
      </svg>
    </span>

    <h2>先接入你的大模型</h2>
    <p class="lead">
      这个站点只提供练习界面，对话与纠错由你自己的模型账号生成，不花站点的额度。
    </p>

    <ol class="steps">
      <li>
        <span class="step">1</span>
        <span>
          去
          <a v-if="props.option" :href="props.option.keyUrl" target="_blank" rel="noopener noreferrer">
            {{ props.option.label }} ↗
          </a>
          <template v-else>任意模型厂商</template>
          申请一个 API Key
        </span>
      </li>
      <li><span class="step">2</span><span>在弹窗里粘贴，点「测试并保存」</span></li>
      <li><span class="step">3</span><span>回到这里按住按钮，就能开口练习</span></li>
    </ol>

    <button class="cta" type="button" @click="emit('open')">填写 API Key</button>

    <p class="fine">Key 只存在你的浏览器里，不会上传到服务器</p>
  </section>
</template>

<style scoped>
.setup-card {
  height: 100%;
  max-height: 300px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 4px 10px;
  text-align: center;
}

.badge {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 11px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.badge svg {
  width: 18px;
  height: 18px;
}

h2 {
  font-size: 15px;
}

.lead {
  max-width: 360px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--color-text-muted);
}

.steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--color-text-muted);
}

.steps li {
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
}

.step {
  flex: none;
  width: 17px;
  height: 17px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--color-surface-hover);
  color: var(--color-text-muted);
  font-size: 10.5px;
  font-weight: 600;
}

.steps a {
  color: var(--color-primary);
  text-decoration: none;
}

.steps a:hover {
  text-decoration: underline;
}

.cta {
  margin-top: 4px;
  height: 36px;
  padding: 0 20px;
  border: none;
  border-radius: 10px;
  background: var(--color-primary-fill);
  color: var(--color-on-primary);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.16s ease;
}

.cta:hover {
  opacity: 0.9;
}

.cta:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.fine {
  font-size: 11.5px;
  color: var(--color-text-faint);
}

@media (max-width: 520px) {
  .setup-card {
    max-height: none;
  }
}
</style>