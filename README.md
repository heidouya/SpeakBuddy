# SpeakBuddy 英语口语陪练

网页版英语口语陪练。当前阶段只做最小可用版：卡通形象 + 浏览器语音对话 + 材料上传。

## 技术栈

- 前端：Vue 3 + Vite + TypeScript
- 后端：NestJS + TypeScript

## 目录结构

```
SpeakBuddy/
├── client/                 # 前端 Vue3 + Vite + TS
│   └── src/
│       ├── components/     # UI 组件（Avatar / Recorder / FileUpload / ChatMessage…）
│       ├── services/       # http.ts 通用请求封装、health.service.ts、后续 asr/tts 封装
│       ├── types/          # 与后端接口对齐的 TS 类型
│       └── App.vue
└── server/                 # 后端 NestJS
    └── src/
        ├── modules/        # 业务模块，一个模块一个目录
        │   └── health/     # 健康检查（已验证前后端连通）
        └── main.ts         # 全局 /api 前缀、CORS
```

## 本地启动

开发需要两个终端：

```bash
# 终端 1：后端
cd server
npm install
npm run start:dev          # http://localhost:3000/api

# 终端 2：前端
cd client
npm install
npm run dev                # http://localhost:5173
```

前端请求统一写相对路径 `/api/xxx`，开发期由 Vite 代理转发到 3000 端口（见 `client/vite.config.ts`），
所以浏览器里不存在跨域问题，后端 API key 也永远不会出现在前端代码里。

### 环境变量

后端可选：`PORT`（默认 3000）、`CORS_ORIGIN`（默认 `http://localhost:5173`）。
大模型密钥在后续「LLM 代理模块」接入，同样只放后端。

## 模块进度

- [x] 模块 1：工程骨架 + 前后端连通（`GET /api/health`）
- [x] 模块 2：虚拟形象组件（`components/Avatar.vue`）+ 主页面布局
- [x] 模块 3：录音组件（`components/Recorder.vue`）+ 浏览器 ASR 识别（`services/asr.service.ts`）
- [ ] 模块 4：会话存储 + LLM 代理对话
- [ ] 模块 5：TTS 播放 + 字幕联动
- [ ] 模块 6：文件上传 + 后端解析（txt / pdf / docx）

## 浏览器要求

语音识别用浏览器原生 Web Speech API，**推荐 Edge**（走微软语音服务，国内可用）。
Chrome 的识别服务依赖 Google 服务器，国内网络下可能一直停留在「正在听你说」或报 `network` 错误。
录音需要麦克风权限，localhost 属于安全上下文，可以直接申请。

## Git 规范

- Conventional Commits，提交信息中文，例如 `feat: 新增录音组件`
- 一个最小单元一次提交，不攒大块