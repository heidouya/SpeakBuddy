<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { fetchHealth } from '@/services/health.service'

type ConnectionState = 'checking' | 'online' | 'offline'

/** 后端连通状态，模块 1 只验证前后端能否跑通，真正的对话界面在后续模块里加 */
const connection = ref<ConnectionState>('checking')
const serverVersion = ref('')

async function checkBackend(): Promise<void> {
  connection.value = 'checking'
  try {
    const health = await fetchHealth()
    serverVersion.value = health.version
    connection.value = 'online'
  } catch {
    connection.value = 'offline'
  }
}

onMounted(checkBackend)
</script>

<template>
  <main class="page">
    <header class="header">
      <h1 class="title">SpeakBuddy</h1>
      <p class="subtitle">网页版英语口语陪练 · 最小可用版</p>
    </header>

    <section class="card">
      <div class="status-row">
        <span class="status-dot" :class="connection" />
        <span class="status-text">
          {{
            connection === 'checking'
              ? '正在检查后端服务…'
              : connection === 'online'
                ? `后端已连通（v${serverVersion}）`
                : '后端未连通，请确认 server 已启动'
          }}
        </span>
        <button class="retry" type="button" @click="checkBackend">重新检测</button>
      </div>

      <p class="note">
        当前完成的是工程骨架：前端 Vue3 + Vite + TypeScript、后端 NestJS，接口统一挂在
        <code>/api</code> 下。虚拟形象、录音、语音识别、对话、文件上传会在后续模块逐个接入。
      </p>
    </section>
  </main>
</template>

<style scoped>
.page {
  max-width: 780px;
  margin: 0 auto;
  padding: 64px 24px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.header {
  text-align: center;
}

.title {
  font-size: 34px;
  letter-spacing: -0.5px;
}

.subtitle {
  margin-top: 8px;
  color: var(--color-text-muted);
}

.card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.status-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.status-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--color-text-muted);
  flex: none;
}

.status-dot.online {
  background: var(--color-success);
}

.status-dot.offline {
  background: var(--color-danger);
}

.status-text {
  flex: 1;
}

.retry {
  border: 1px solid var(--color-border);
  background: transparent;
  border-radius: var(--radius-md);
  padding: 6px 12px;
  font-size: 13px;
  color: var(--color-text-muted);
  cursor: pointer;
  transition: border-color 0.2s, color 0.2s;
}

.retry:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.note {
  color: var(--color-text-muted);
  font-size: 14px;
}

code {
  background: #f1f3f9;
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 13px;
}
</style>