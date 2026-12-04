# 项目状态

> 最后更新：2026-12-05，对应提交 `d96dc71`
> 这份文件只描述「现在是什么状态」，历史细节看 `git log`，取舍理由看 `docs/decisions.md`。
> 落后太多时 `npm run check:docs` 会提示。

## 已完成（已验证）

- 工程骨架：Vue3 + Vite + TS / NestJS + TS 两个独立工程，`/api` 前缀、CORS、Vite 代理
- 健康检查：`GET /api/health`，页头有连通徽标与重试
- 虚拟形象：纯 SVG + CSS，`status` 驱动 idle / listening / thinking / speaking 四种动效
- 录音与识别：浏览器 Web Speech API 封装为 `AsrProvider`，按语种设置 `recognition.lang`
- 会话与对话：内存会话（40 条上限、2 小时空闲清理），`POST /api/chat/message`，OpenAI 兼容协议
- 朗读与字幕：`TtsProvider` 逐句朗读 + 字幕逐句高亮，页头小喇叭开关
- 材料上传：`POST /api/files/upload`（txt / pdf / docx，5MB，2 万字符截断），预览与清空
- 多语种：英语、日语、韩语、法语、德语对外；中文 `?lang=zh` 内部验证
- 语种选择器：自绘下拉面板（圆角卡片、选中打勾、中文名副标签），支持上下键 / Home / End / 回车 / Esc 与点击外部收起
- 材料语言与练习语言不一致：后端粗判材料语种，面板提示，提示词追加跨语言规则

## 当前对外能力

- 语种：English / 日本語 / 한국어 / Français / Deutsch
- 材料：txt / pdf / docx，单文件 5MB
- 浏览器：推荐 Edge（语音识别走微软服务）

## 已知限制

- 材料与会话都在内存里，后端重启即失效
- 中文未对外开放：面向学中文的用户的界面语言与纠错口径还没设计，不能只翻开关
- 拉丁字母材料无法区分英 / 法 / 德，只在跨文字体系时判定语种不一致
- 材料语种按字符占比判定，中英各半的混排材料结果可能摆动，暂未按段落取众数
- 法语提示词要求默认 tu，实测模型有时仍用 vous，约束不够硬
- 语音识别与朗读的真实听感只能人工验证；无头浏览器拿不到麦克风

## 下一步候选

1. 材料语种按段落统计取众数，低于阈值标为未知
2. 收紧法语 / 德语的人称与礼貌级别约束
3. 中文场景单独设计（用户群、界面语言、纠错口径）
4. 会话与材料的持久化（Redis / 数据库），接口保持不变

## 验证方式

- 后端单测：`npm run test:server`（语种识别、提示词、会话、文件、健康检查）
- 前端类型：`cd client && npx vue-tsc --noEmit`
- 文档新鲜度：`npm run check:docs`（落后超过 10 个提交会报错）
- 新项目初始化清单：`docs/templates/new-project-init.md`（可复制到别的项目）
- 真实对话：`server/.env` 配好 `LLM_API_KEY` 后直接调接口或页面说话
- 无界面验证：CDP 驱动 Edge 无头实例，注入文件、读 DOM 文案、截图