<script setup lang="ts">
import type { AvatarStatus } from '@/types/avatar'

/**
 * 虚拟陪练形象（当前为纯 SVG + CSS 动画的占位实现）。
 *
 * 对外只暴露一个 status 属性，内部怎么画与外部无关：
 * 后续接数字人 SDK 时，替换本组件内部实现即可，App 与对话逻辑不需要改动。
 */
const { status = 'idle' } = defineProps<{
  /** 形象状态，驱动眨眼、口型与光环动效 */
  status?: AvatarStatus
}>()
</script>

<template>
  <div class="avatar" :class="`avatar--${status}`">
    <svg viewBox="0 0 220 220" role="img" aria-label="SpeakBuddy 虚拟陪练形象">
      <defs>
        <linearGradient id="sb-head" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#8aa0ff" />
          <stop offset="100%" stop-color="#4f6ef7" />
        </linearGradient>
        <linearGradient id="sb-halo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#4f6ef7" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#8aa0ff" stop-opacity="0.06" />
        </linearGradient>
      </defs>

      <circle class="halo" cx="110" cy="110" r="98" fill="url(#sb-halo)" />

      <g class="buddy">
        <path
          class="band"
          d="M52 92a58 58 0 0 1 116 0"
          fill="none"
          stroke="#3c55d6"
          stroke-width="9"
          stroke-linecap="round"
        />
        <rect class="pad pad--left" x="36" y="86" width="18" height="34" rx="9" fill="#3c55d6" />
        <rect class="pad pad--right" x="166" y="86" width="18" height="34" rx="9" fill="#3c55d6" />

        <rect class="head" x="48" y="42" width="124" height="116" rx="50" fill="url(#sb-head)" />

        <circle class="cheek" cx="77" cy="122" r="9" fill="#ff9db1" opacity="0.45" />
        <circle class="cheek" cx="143" cy="122" r="9" fill="#ff9db1" opacity="0.45" />

        <!-- 正常：睁眼 + 小方嘴 -->
        <template v-if="status !== 'offline'">
          <ellipse class="eye eye--left" cx="88" cy="98" rx="7.5" ry="9.5" fill="#20274a" />
          <ellipse class="eye eye--right" cx="132" cy="98" rx="7.5" ry="9.5" fill="#20274a" />

          <rect class="mouth" x="96" y="130" width="28" height="9" rx="4.5" fill="#20274a" />
        </template>

        <!-- 掉线：垂着眼、撇着嘴、挂一滴泪；不眨眼也不动，安静等人来修 -->
        <template v-else>
          <path class="eye-closed" d="M80 99q8 8 16 0" />
          <path class="eye-closed" d="M124 99q8 8 16 0" />
          <path class="frown" d="M96 142q14-12 28 0" />
          <path
            class="tear"
            d="M137 104c0 0 4.6 5.2 4.6 8a4.6 4.6 0 0 1-9.2 0c0-2.8 4.6-8 4.6-8z"
          />
        </template>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.avatar {
  width: 100%;
  max-width: 260px;
  margin: 0 auto;
  animation: float 5s ease-in-out infinite;
}

svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

.halo {
  transform-origin: 110px 110px;
  transition: opacity 0.3s ease;
}

.eye {
  transform-box: fill-box;
  transform-origin: center;
  animation: blink 5.5s infinite;
}

.mouth {
  transform-box: fill-box;
  transform-origin: center;
  transition: transform 0.2s ease;
}

.pad {
  transition: filter 0.3s ease;
}

.eye-closed,
.frown {
  fill: none;
  stroke: #20274a;
  stroke-width: 4.6;
  stroke-linecap: round;
}

.tear {
  fill: #9dc0ff;
}

/* 掉线：光环褪掉，整个人安静下来，靠表情和下面的按钮说明发生了什么 */
.avatar--offline .halo {
  opacity: 0.32;
}

.avatar--offline .cheek {
  opacity: 0.2;
}

/* 听：光环呼吸 + 耳机微光，暗示正在采集语音 */
.avatar--listening .halo {
  animation: pulse 1.6s ease-in-out infinite;
}

.avatar--listening .pad {
  filter: drop-shadow(0 0 6px rgba(79, 110, 247, 0.85));
}

/* 想：光环缓慢转动（虚线感），表示处理中 */
.avatar--thinking .halo {
  animation: spin 3.6s linear infinite;
}

/* 说：口型开合 + 头部轻点 */
.avatar--speaking .mouth {
  animation: talk 0.42s ease-in-out infinite;
}

.avatar--speaking .buddy {
  animation: nod 0.84s ease-in-out infinite;
}

.buddy {
  transform-box: fill-box;
  transform-origin: center bottom;
}

@keyframes float {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-6px);
  }
}

@keyframes blink {
  0%,
  92%,
  100% {
    transform: scaleY(1);
  }
  95% {
    transform: scaleY(0.12);
  }
}

@keyframes pulse {
  0%,
  100% {
    transform: scale(1);
    opacity: 1;
  }
  50% {
    transform: scale(1.05);
    opacity: 0.55;
  }
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@keyframes talk {
  0%,
  100% {
    transform: scaleY(1);
  }
  50% {
    transform: scaleY(2.1);
  }
}

@keyframes nod {
  0%,
  100% {
    transform: rotate(0deg);
  }
  50% {
    transform: rotate(-1.6deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .avatar,
  .halo,
  .eye,
  .mouth,
  .buddy {
    animation: none !important;
  }
}
</style>