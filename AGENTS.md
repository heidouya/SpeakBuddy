# AGENTS.md

给接手的 AI 或新协作者看的入口文件。**先读这份，再读 `docs/status.md`，最后看 `git log --oneline -15`。**

## 项目是什么

SpeakBuddy：网页版口语陪练。用户按住按钮说目标语言 → 浏览器识别成文字 → 后端代理大模型生成回复 → 浏览器朗读并同步字幕。支持上传 txt / pdf / docx 作为练习材料。

定位是最小可用版，刻意不做：发音打分、数字人唇动、登录、数据库持久化、支付。流式输出已做（文本 SSE + 按句切分的增量朗读），但**不做逐字流式语音**——那要换能流式合成的云端 TTS。

项目要往 agent 应用方向做，下一阶段主线是工具调用与多步编排；具体计划、验收标准和接手须知都写在 `docs/status.md`，改动前先读那里。

## 技术栈与结构

- 前端 `client/`：Vue 3 + Vite + TypeScript，`@` 指向 `src`
- 后端 `server/`：NestJS + TypeScript（ESM），全局前缀 `/api`，端口 3000
- 数据库：Postgres + Prisma 7（驱动适配器 `@prisma/adapter-pg`），生词本用；`vocab_entries` 的 `embedding` 是 `vector(1024)`（pgvector），语义复习靠它；没配 `DATABASE_URL` 自动退回内存存储，没配 `EMBEDDING_*` 语义检索自动关掉

```
client/src/
├── components/        Avatar（虚拟形象）、Recorder（录音）、ChatHistory（字幕）、
│                      MaterialPanel / FileUpload（材料）、layout/（AppHeader、LanguageSelect）
├── composables/       useBackendHealth
├── services/          http、health、chat、file、asr、tts
├── types/             avatar、chat、health、language、material、speech-recognition
└── utils/             text（按语种断句）

server/src/
├── common/            language-detect（材料语种轻量识别）
├── modules/
│   ├── health/        GET /api/health
│   ├── session/       内存会话（历史 + 材料），2 小时空闲清理
│   ├── llm/           OpenAI 兼容代理：访客密钥按请求透传，厂商地址走白名单，流式含 tool_calls 累积
│   ├── chat/          POST /api/chat/message、/stream，多语种提示词 + agent loop（agent.loop.ts）
│   ├── tools/         工具注册表与三个工具：lookup_word、save_vocab、list_vocab
│   ├── vocab/         生词本存储：PrismaService + VocabStore（Postgres / 内存两个实现，前者向量走原始 SQL）；embedding.service（OpenAI 兼容 /embeddings，可选）
│   ├── metrics/       调用流水与聚合指标（模型 + 工具），GET /api/metrics
│   ├── rate-limit/    按 IP 的令牌桶，路由用 @RateLimit() 开启
│   └── files/         上传解析 + 材料挂载/清空
└── main.ts            全局前缀、CORS、参数校验
```

## 常用命令

```bash
# 根目录
npm run dev:client        # 前端 5173
npm run dev:server        # 后端 3000（watch）
npm run build             # 两端构建
npm run test:server       # 后端单测（vitest）
npm run check:docs        # 检查 docs/status.md 是否落后于当前提交
npm run eval              # 提示词评测，真实调用模型，需 server/.env 配好密钥
npm run eval:tools        # 工具选择评测，真实调用，比 eval 更贵（每条至少两轮）

# 前端
cd client && npm run dev
cd client && npm run typecheck     # 类型检查（vue-tsc -b）

# 后端
cd server && npm run build
cd server && npx vitest run

# 数据库（生词本）
cd server && npm run db:generate   # 生成 Prisma 客户端（npm install 的 postinstall 也会跑）
cd server && npm run db:migrate    # 按 schema.prisma 建表 / 生成迁移，需先配 DATABASE_URL
cd server && npm run db:studio     # 浏览器里看表
```

环境变量：复制 `server/.env.example` 为 `server/.env` 后填 `LLM_API_KEY`；想做语义复习再填 `EMBEDDING_BASE_URL` / `EMBEDDING_API_KEY` / `EMBEDDING_MODEL`（任意 OpenAI 兼容 `/embeddings`，维度须为 1024）。**站点自己的密钥只放 `.env`，永不进仓库、不进对话**；访客可以在页面设置面板里填自己的密钥，只存在他的浏览器里。

## 协作约定

1. 提交信息用中文 Conventional Commits（`feat` / `fix` / `docs` / `style` / `refactor` / `perf` / `chore` / `test`）
2. 细粒度提交：一个最小单元一次提交，不攒大块
3. 写完小单元直接提交，不必等确认
4. **每完成一个单元，同步更新 `docs/status.md`**（进度、下一步、已知限制），并把开头的「对应提交」改成当前提交
5. 做出非显然的取舍时，在 `docs/decisions.md` 追加一条，两三行讲清为什么
6. 状态与决策里只写工程事实：不写本机绝对路径、内网地址、密钥、成本推算、个人信息
7. **提交前先 `git status`**：确认没有遗漏的文件，也确认没有把不该进仓库的东西加进去

## 加一个语种的步骤

1. `client/src/types/language.ts` 加一条：显示名、`asrLang`、`ttsLang`、`terminators`、示例句、`released`
2. `client/src/services/tts.service.ts` 的 `PREFERRED_VOICE_HINTS` 加该语种常见音色名
3. `server/src/modules/chat/chat.prompt.ts` 的 `SUPPORTED_LANGUAGES` 与 `PROFILES` 加该语种档案（纠错重点、口语风格、纠错标签；人称有特殊要求的再填 `addressing` 与 `closingReminder`）
4. `released: false` 先用 `?lang=xx` 验证识别、断句、朗读、字幕，确认后再置 `true`

## 已知坑

- **`vue-tsc --noEmit` 什么都不检查**：`client/tsconfig.json` 是 solution 风格（`"files": []` + 两个 references），直接 `--noEmit` 一个文件都不收，永远返回 0。类型检查一律用 `npm run typecheck`（即 `vue-tsc -b`）
- **`npm install` 会失败**：npm 10 的 arborist bug（`Cannot read properties of null (reading 'edgesOut')`），`server/.npmrc` 已写 `legacy-peer-deps=true`，手工装包时也要带 `--legacy-peer-deps`
- **ESM 循环引用不会在单测里暴露**：注入令牌（如 `LLM_PROVIDER`）若放在 module 文件里，controller 与 module 互相 import，只有真正起服务时才报 `Cannot access before initialization`。令牌统一放 `*.tokens.ts`；改完后端至少 `npm run build` 再起一次服务
- **TS 6 不能再用 `baseUrl`**：`paths` 里写相对 tsconfig 的路径
- **语音识别和朗读依赖浏览器与系统**：推荐 Edge；Chrome 的识别服务依赖 Google，国内可能报 `network`。设备没装对应语音包时朗读会提示「只能看文字」，这是预期行为，不要用别的语种音色兜底
- **无头浏览器验证**：Chrome 起 `--remote-debugging-port` 会立刻退出，用 Edge；文件上传可走 CDP `DOM.setFileInputFiles`
- **Vite 残留 command lock**：异常退出后再启动会报「Found another Vite dev process」，先按提示里的 PID 结束进程，必要时 `--bypass-lock`
- **端口清理**：Windows 上 `taskkill` 可能报进程不存在但端口仍占用，用 `Get-NetTCPConnection -LocalPort 3000` 查 PID 再 `Stop-Process`
- **Prisma 生成的客户端不在仓库里**：`server/src/generated/prisma` 已 gitignore，靠 `npm install` 的 `postinstall`（即 `prisma generate`）产出。拉下来构建报「找不到 `../../generated/prisma/client.js`」就是没生成，跑 `npm run db:generate`。generate 是纯本地操作，不需要连库
- **Prisma 7 用驱动适配器**：`new PrismaClient({ adapter: new PrismaPg(url) })`，没有 `url` 的旧写法跑不起来；schema 里也没有 `url`，连接串来自 `prisma7.config.ts`（CLI）与 `ConfigService`（运行时）
- **pgvector 列不进迁移**：`embedding Unsupported("vector(1024)")` 只声明类型，`prisma migrate` 不会生成 `CREATE EXTENSION`；仓库里的 `prisma/migrations/…_init_vocab/migration.sql` 已手工补在最前面，HNSW 索引在第二条手写迁移里。重建库时直接 `npm run db:migrate`，不用再手工补
- **云库（Supabase）要用池地址**：直连域名 `db.<ref>.supabase.co` 只有 AAAA 记录，没有 IPv6 的机器会 `ENOTFOUND`。用 `aws-1-<区域>.pooler.supabase.com:5432`，且连接串要带 `?sslmode=require&uselibpqcompat=true`——pg 8.16 后 `sslmode=require` 等同 `verify-full`，不放这个开关会报 `self-signed certificate in certificate chain`（TlsConnectionError）。密码里的 `@` 要写成 `%40`
- **`vocab_entries.id` 是 TEXT 不是 uuid 类型**：原始 SQL 里不要再写 `::uuid` 强转，`text = uuid` 没有对应运算符，会直接报错
- **向量维度是硬的**：`EMBEDDING_DIMENSIONS` 与 `vector(1024)` 必须一致，否则写入直接失败。`EmbeddingService` 发现维度不符会返回 `null`（词条退化成按时间取），不会写脏数据；换模型要同时改 schema 并重跑迁移
- **Prisma `Json?` 列清空不能直接赋 `null`**：写 JSON 列要清空时用 `Prisma.JsonNull`（`import { Prisma } from '../../generated/prisma/client.js'`），直接传 `null` 会报类型不匹配；对象值正常传对象即可。读回时按结构校验字段存在再还原成 `SessionScenario` 这类类型，脏数据兜底 `null`

## 不该进仓库的东西

`.env` 与任何密钥、会话原始记录、截图、临时验证脚本、`testdata/` 素材、`server/src/generated/`（Prisma 客户端）。个人备忘放 `.local/`（已忽略）。

## 开新项目时

文档怎么起、跟 AI 怎么说的可复制清单见 `docs/templates/new-project-init.md`，不在这里重复。