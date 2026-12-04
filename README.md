# SpeakBuddy 口语陪练

网页版口语陪练。当前阶段只做最小可用版：卡通形象 + 浏览器语音对话 + 材料上传。
对外提供英语、日语、韩语、法语、德语；中文已接入，先在内部验证，用 `?lang=zh` 进入。

项目文档：

- `AGENTS.md`：给 AI 与新协作者的入口，含结构、命令、约定、已知坑
- `docs/status.md`：当前进度、对外能力、已知限制、下一步
- `docs/decisions.md`：非显然取舍的记录（做与不做的理由）

## 技术栈

- 前端：Vue 3 + Vite + TypeScript
- 后端：NestJS + TypeScript

## 目录结构

```
SpeakBuddy/
├── client/                 # 前端 Vue3 + Vite + TS
│   └── src/
│       ├── components/     # UI 组件（Avatar / Recorder / ChatHistory / layout…）
│       ├── composables/    # 组合式函数（useBackendHealth）
│       ├── services/       # http 封装、health、chat、asr
│       ├── types/          # 与后端接口对齐的 TS 类型
│       └── App.vue
└── server/                 # 后端 NestJS
    └── src/
        ├── modules/
        │   ├── health/     # 健康检查 GET /api/health
        │   ├── session/    # 内存会话存储（历史 + 材料）
        │   ├── llm/        # OpenAI 兼容协议代理，密钥只在后端
        │   └── chat/       # 对话接口 POST /api/chat/message
        └── main.ts         # 全局 /api 前缀、CORS、参数校验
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

先复制模板：

```bash
cd server
copy .env.example .env     # macOS / Linux 用 cp
```

| 变量 | 说明 |
| --- | --- |
| `LLM_API_KEY` | **必填**，大模型密钥，只放后端，不要提交到仓库 |
| `LLM_BASE_URL` | 默认 `https://api.deepseek.com/v1`，换通义 / Kimi / OpenAI 只改这里 |
| `LLM_MODEL` | 默认 `deepseek-chat` |
| `LLM_MAX_TOKENS` | 默认 300，口语陪练不需要长回复 |
| `LLM_TEMPERATURE` | 默认 0.7 |
| `PORT` / `CORS_ORIGIN` | 默认 3000 / `http://localhost:5173` |

没填 `LLM_API_KEY` 时服务能正常启动，但对话接口会返回 503 并提示原因，方便排查。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| POST | `/api/chat/message` | 发送一句话，返回目标语种回复；首次不传 `sessionId`，响应里会返回新的；可选 `language`（`en` / `ja` / `ko` / `zh` / `fr` / `de`，不传按英语） |

## 多语种

语种配置集中在两处，加语言时只改这两处：

- 前端 `client/src/types/language.ts`：显示名、ASR 语言、TTS 语言、句末标点、示例句子、是否对外开放
- 后端 `server/src/modules/chat/chat.prompt.ts`：`SUPPORTED_LANGUAGES` 与各语种的提示词档案（纠错重点、口语风格；人称有特殊要求的语种再填 `addressing` 与 `closingReminder`）

配套逻辑都从配置读，不再写死语言：

- 断句按语种标点切分（`utils/text.ts`），中日文认 `。！？`，否则整段会被当作一句
- 朗读前先算可念文本（`speakableText`）：引号里属于另一种文字体系的片段不读，拉丁语系回复连没加引号的中日韩残留一起清掉；字幕仍照常显示原话，两边共用同一份切句结果
- 识别把语种传给 `recognition.lang`，朗读按语种挑音色；设备缺少对应语音包时只提示、不用别的语种音色硬念
- 页头选择器只列已开放语种；`?lang=zh` 可强制进入中文链路做内部验证

新增一个语种的最小步骤：两处配置各加一条 → 把 `released` 置为 `false` 先用 `?lang=xx` 验证识别、朗读、断句 → 确认可用后再置 `true` 对外。

### 材料和练习语种不一致

上传的材料不要求和练习语种一致，比如中文讲义配日语练习：

- 上传后后端用 `server/src/common/language-detect.ts` 粗判材料语种（中 / 日 / 韩 / 拉丁字母 / 未知），随上传结果一起返回
- 材料面板会提示「材料是中文，会按日语讲解和练习」
- 提示词基础规则统一口径：全程只用练习语种，唯一例外是回声学习者的原话；问某个说法怎么讲时，先给练习语种的表达，再回声原句，且只回几个词、去掉它自己的标点
- 材料和练习语种不一致时追加规则：材料只提供场景、要点和词汇，不许把材料原文贴进回复

拉丁字母材料无法区分英 / 法 / 德，因此只在「拉丁 vs 中日韩」这种跨文字体系时才判定为不一致，避免英文材料配英语练习被误报。

## 模块进度

- [x] 模块 1：工程骨架 + 前后端连通（`GET /api/health`）
- [x] 模块 2：虚拟形象组件（`components/Avatar.vue`）+ 主页面布局
- [x] 模块 3：录音组件（`components/Recorder.vue`）+ 浏览器 ASR 识别（`services/asr.service.ts`）
- [x] 模块 4：会话存储 + LLM 代理对话（`POST /api/chat/message`）
- [x] 模块 5：TTS 播放 + 字幕逐句高亮（`services/tts.service.ts`）
- [x] 模块 6：文件上传 + 后端解析（txt / pdf / docx）

## 主题

浅色 / 深色两套，页头最右侧的月亮 / 太阳按钮切换，不写文字，靠 `title` 与 `aria-label` 说明。

- 首次进入跟随系统 `prefers-color-scheme`；手动切过之后记住选择（`localStorage` 的 `speakbuddy.theme`），不再跟系统变
- `index.html` 里有一小段内联脚本，在样式生效前就把 `data-theme` 定好，深色下不会先闪一屏白
- 颜色只在 `src/style.css` 的 `:root` 与 `[data-theme='dark']` 里定义，组件一律用变量；`--color-primary` 用于文字 / 图标，铺底用 `--color-primary-fill`，这样深色下白字仍然压得住

## 浏览器要求

语音识别用浏览器原生 Web Speech API，**推荐 Edge**（走微软语音服务，国内可用）。
Chrome 的识别服务依赖 Google 服务器，国内网络下可能一直停留在「正在听你说」或报 `network` 错误。
录音需要麦克风权限，localhost 属于安全上下文，可以直接申请。

语音播放用原生 `speechSynthesis`，逐句朗读时字幕会同步高亮当前句。
播放期间录音按钮会自动禁用，避免把自己的声音录进去；不想听可以点页头的小喇叭关掉自动朗读。
音色来自系统语音包：切换语种后如果设备没装对应语音包，页面会提示「只能看文字」，不会用别的语种音色硬读。

## Git 规范

- Conventional Commits，提交信息中文，例如 `feat: 新增录音组件`
- 一个最小单元一次提交，不攒大块