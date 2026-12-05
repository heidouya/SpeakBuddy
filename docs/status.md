# 项目状态

> 最后更新：2026-12-05，对应提交 `977b0ac`
> 这份文件只描述「现在是什么状态」，历史细节看 `git log`，取舍理由看 `docs/decisions.md`。
> 落后太多时 `npm run check:docs` 会提示。

## 已完成（已验证）

- 工程骨架：Vue3 + Vite + TS / NestJS + TS 两个独立工程，`/api` 前缀、CORS、Vite 代理
- 健康检查：`GET /api/health`，掉线时形象变哭脸 + 「重试连接」，掉线期间每 10 秒静默重试，恢复后自动回到待机
- 虚拟形象：纯 SVG + CSS，`status` 驱动 idle / listening / thinking / speaking / offline 五种动效；下方文案「准备就绪」带绿点、「后端暂时没响应」带红点
- 录音与识别：浏览器 Web Speech API 封装为 `AsrProvider`，按语种设置 `recognition.lang`
- 会话与对话：内存会话（40 条上限、2 小时空闲清理），`POST /api/chat/message`，OpenAI 兼容协议
- 朗读与字幕：`TtsProvider` 逐句朗读 + 字幕逐句高亮，页头小喇叭开关
- 材料上传：`POST /api/files/upload`（txt / pdf / docx，5MB，2 万字符截断），预览与清空
- 多语种：英语、日语、韩语、法语、德语对外；中文 `?lang=zh` 内部验证
- 语种选择器：自绘下拉面板（圆角卡片、选中打勾、中文名副标签、宽度自适应语种名），支持上下键 / Home / End / 首字母跳转 / 回车 / Esc 与点击外部收起
- 页头只放品牌、语种、设置、朗读、主题，连通状态不占位置；≤560px 收掉品牌文案只留 SB 徽标
- 提示位：错误 / 朗读中 / 语种切换共用一行固定高度，换文案只做淡入淡出，一次性提示 4.5 秒自动退场；切换语种成功不提示，只有缺语音包时说明；密钥类错误不弹面板，只在提示行后面挂一个「重新填写」按钮，同时设置按钮亮起待处理小圆点
- 材料语言与练习语言不一致：后端粗判材料语种，面板提示，提示词追加跨语言规则
- 提示词口径：回复结构固定为「回答 → 最多一条提示 → 一个追问」；问「怎么说」先给练习语种表达再回声原句，回声只取几个词、去标点、放句尾、不能是整句；追问约束是规则列表最后一条：只有一个问句且必须是最后一句，回答与提示都是陈述句、不许出现反问，追问之后不许再有任何内容
- 朗读跳过念不出来的引用：引号里另有文字体系的片段不去读，拉丁语系回复连没加引号的中日韩字符一起清掉，字幕照常显示
- 人称约束：法语 tu、德语 du 单独成一条规则，正文与末尾各约束一次，切换条件改为「学习者连续多次用 vous / Sie」
- 主题切换：浅色 / 深色两套，页头最右侧月亮 / 太阳按钮，不写字；默认跟随系统，手动切过后记住；颜色全部收进 `style.css` 的两组变量，深色下不会闪白
- 回复重播：助手气泡右下角小喇叭按钮，手动再听一遍；重播不受自动朗读开关约束，复用逐句高亮与录音按钮禁用状态
- 中文译文：助手气泡「译文」按钮点击后才请求（懒加载），后端直译、不纠错不展开；译文存内存，次级小字挂在原文下方，可展开收起、失败可重试；不参与朗读与字幕高亮
- 操作按钮对齐：重播喇叭与译文按钮共用一行 flex 居中，统一 28px 高度与 6px 间距，图标与文字垂直对齐
- 访客自带密钥：设置面板可选 DeepSeek / Kimi / 通义千问 / 智谱 GLM / OpenAI，填 Key 点「测试并保存」，只把验证通过的存进浏览器 localStorage；校验失败时输入框转红框，重新输入即恢复；面板打开时聚焦密钥框，鼠标选完厂商若框为空也自动聚焦，方便直接粘贴
- 密钥管理：已保存时输入框下方固定一条状态条（绿点 + 厂商 + 掩码尾号），右侧带图标的清除按钮；清除是两段式确认，三秒不动自动退回，清完留在面板里可直接填新的
- 换厂商不串密钥：每家单独记草稿，切到没配过的厂商输入框留空，切回已保存的那家再带回密钥；已存的密钥不属于当前厂商时状态条褪色并标「（未使用）」
- 首屏引导：站点没配 `LLM_API_KEY` 时聊天区显示引导卡片（三步说明 + 「填写 API Key」按钮），录音禁用；原因只由卡片说明，提示位不重复、不自动弹面板
- 密钥错误联动：401 自动拉起设置面板并提示「被厂商拒绝」，站点自带 Key 失效时提示可换自己的
- 页头接入状态：设置按钮在缺密钥时带小圆点，title 说明现在接的是哪家厂商
- 提示词评测：17 条用例覆盖英/日/韩/法/德/中六种语种，判分器是不联网的纯函数（34 个单测），支持重复采样、按语种/用例筛选、干跑，以及只重判不重调的「回放」模式；报告落 `server/eval/reports/`（已忽略），用法见 `server/eval/README.md`
- 评测基线（DeepSeek，温度 0.7，每批 51 次调用）：改提示词前总体 86%，把「只能有一个问句」收成硬规则后两批分别是 94% 与 98%，合计 96%；「恰好一个追问」86% → 97%，「先回答再追问」与「人称一致」均到 100%
- 流式输出：`POST /api/chat/stream` 走 SSE，事件序列 `session` → 若干 `delta` → `done`；首个 delta 一到就把「正在思考」气泡换成真实回复并逐字追加，页面不会先空等整段；`ChatHistory` 同时盯「消息条数」和「最后一条有多长」，流式期间也能跟着滚
- 流式下的对话状态：前端用 fetch + `ReadableStream` 读，不用 `EventSource`（要带 POST 体和访客密钥头）；客户端中途断开等于这次没说成，服务端不写半截历史，前端也会把半截气泡撤掉，保证「屏幕上看到的助手消息」和「服务端历史里的那条」一致
- 首字延迟实测（DeepSeek `deepseek-chat`，本地直连 3000，短句）：首个 delta 0.29–0.50 秒，整段 0.48–0.86 秒，40–67 个 delta
- 增量朗读：TTS 的接口从「整段 speak」改成「可追加的流」——每段 delta 一进来就喂给它，攒够一句立刻念、半句留在缓冲里等下文。开口时间从此只取决于第一句什么时候成型，不再等整段回复
- 断句缓冲抽成纯函数 `takeCompleteSentences()`（`utils/text.ts`），和字幕高亮共用同一份切句结果，句子编号才对得上；句末收尾字符统一成一份 `SENTENCE_CLOSERS`，顺带修掉直引号 `"` 与德语收尾 `“` 被漏判、把 `Say "hi."` 切成两截的问题
- 超时分三层：单次尝试（`LLM_ATTEMPT_MS`，流式下只管到第一个字）、总预算（`LLM_BUDGET_MS`，跨重试共享）、流式整段上限（`LLM_STREAM_MAX_MS`，只防跑飞）；三层分开是因为一个数没法同时满足「别让用户等太久」和「别把正常的长回复切掉」
- 失败分类：超时、连不上、限流（429）、上游 5xx 归为可重试；密钥无效、余额不足、请求被拒、密钥缺失一律不重试——重试也是同一个结果，只会多花额度、多让人等
- 重试策略：默认最多两次尝试，退避按次数递增、上限 3 秒，厂商给了 `Retry-After` 就听它的；每次重试前检查剩余预算，等完不够一次尝试就不试了
- 流式只在「还没吐过一个字」之前重试：一旦开口就不再换尝试，否则会出现两个开头
- 实测（真实链路）：正常请求首字 432ms；错误密钥 84ms 单次失败、不重试；假上游第一次 429（`Retry-After: 0`）后自动重试，两次请求后成功，端到端 295ms
- 跨厂商回退：`.env` 里 `LLM_FALLBACK_PROVIDERS=moonshot,zhipu` 配一串候选，密钥按 `LLM_API_KEY_<厂商大写>`、模型与地址按 `LLM_MODEL_<…>` / `LLM_BASE_URL_<…>` 覆盖；没配密钥的回退厂商启动时就被跳过并告警，不会留下半死的候选
- 回退顺序是「先原地重试，再换家」：同一家最多试 `LLM_MAX_ATTEMPTS` 次，仍失败才往下走。换厂商意味着换模型、换语气，能不动就不动
- 访客密钥永远只有一家候选：他自己那把不行就报错，绝不偷偷换到站点密钥（否则用户填的 Key 形同虚设，额度还会被算到站点头上）
- 密钥被拒、余额不足算「这一家的问题」，会往下一家走；请求被拒（材料太长）不换家，换谁都得拒
- 实测（双假上游，主厂商持续 503）：主厂商试两次 → 换到回退厂商 → 264ms 拿到完整回复，日志有「deepseek 不可用（llm_unavailable），改用 moonshot」
- 可观测性：每次模型调用都留一条流水（结局、错误码、按顺序打过哪些厂商、尝试次数、是否回退、首字与总耗时、回复字符数），进程内环形缓冲保留最近 200 条；`GET /api/metrics` 给聚合快照（结局分布、错误码分布、各厂商尝试次数、回退率、首字与总耗时的 p50/p95/max、最近 20 条流水）
- 每次调用同时打一行可 grep 的日志：`模型调用 kind=stream outcome=ok providers=deepseek attempts=1 fallback=false firstTokenMs=415 totalMs=678 chars=146`
- 指标只记工程事实，不记提示词、不记回复正文、不记密钥；`METRICS_TOKEN` 配了就要求 `X-Metrics-Token` 头或 `?token=`，不配则开放（本地开发用）
- 页头有「运行指标」入口（柱状图标）：总调用、成功率、回退率、首字 p95、分位表、失败原因与厂商分布、最近 20 次调用；打开期间每 5 秒自动刷新，`?metrics=1` 直接打开
- 后端配了 `METRICS_TOKEN` 时面板会让人填令牌，只存 sessionStorage；临时实例实测无令牌 401、带 `?token=` 200
- 实测：`/api/metrics` 返回 `total: 2, byOutcome: {ok: 1, error: 1}, byCode: {llm_key_invalid: 1}, latency.firstToken.p50: 415`
- 按 IP 限流：令牌桶（`RATE_LIMIT_PER_MINUTE` 默认 30、`RATE_LIMIT_BURST` 默认 5），只挂在真正花钱或耗 CPU 的路由上——对话、流式、翻译、校验密钥、上传；健康检查、指标、模型配置不限，免得探活和指标面板把用户额度吃掉
- 超限返回 429 + `Retry-After`（秒），响应体是 `{ message, code: 'rate_limited', retryAfterMs }`，和其它错误同一个形状；放行时带 `X-RateLimit-Limit` / `X-RateLimit-Remaining`
- 前端认 429：`ApiError` 带上 `retryAfterMs`（先读响应体，取不到再退回 `Retry-After` 头），命中后进入倒计时——输入区提示「请求有点频繁，N 秒后可以继续」，录音按钮禁用，到点自动恢复
- 被限流的那句话根本没到服务端，前端的用户气泡也一并撤掉，并在提示里写「刚才那句没发出去」；否则屏幕上有一句、上下文里没有，下一轮模型会像没听见
- 选择令牌桶而不是「每分钟固定 N 次」：口语练习是突发性的，固定窗口会在整分钟边界把两句连续的话判成超限；桶允许短时攒着用，长期速率仍压在每分钟 N 次
- 拦截次数单独记进指标 `rateLimited`，不混进 `total` 与错误码——那些请求根本没发起模型调用，混进去会拉低成功率、让人误判模型质量
- 实测（临时实例，突发 1）：第一次 400（空上传，正常业务错误）、第二次 429 且 `Retry-After: 1`、`{"code":"rate_limited","retryAfterMs":938}`，等 1.2 秒后恢复；`/api/metrics` 里 `rateLimited: 1`
- agent loop：`runAgentLoop()`（`chat/agent.loop.ts`）是纯函数，只做三件事——模型直接说话就结束、要工具就执行并回填、轮数用尽就收尾。`AGENT_MAX_TOOL_ROUNDS` 默认 2（硬上限 4），超轮那一轮不再给工具，逼模型直接回答；一句都没说出来时用练习语种的兜底文案顶上
- 流式工具调用：`streamTurn()` 按 index 攒 `delta.tool_calls` 的碎片参数，整条流结束才交出去（半截 JSON 不执行）；模型不调工具时仍是纯流式，首字延迟不受影响。`chatStream()` 退化成「只要文本」的包装，翻译与评测照旧
- 第一个工具 `lookup_word`：本地词表 30 条（英 12 / 日 6 / 韩 4 / 法 4 / 德 4），按原形、变形、假名、`to + 动词` 都能查到；返回中文释义与带译文的例句
- 工具失败一律回填：不存在的工具名（`unknown_tool`）、参数不是合法 JSON（`bad_arguments`）、工具内部抛错（`tool_error`）、词表查不到（`miss`）都转成一条 observation 交给模型，整次对话不中断
- 工具可观测：`GET /api/metrics` 多了 `tools` 段（总次数、ok/miss/error 分布、各工具次数、耗时分位、最近 10 条），页头指标面板里也有一块横条图。流式响应多一个 `tool` 事件：步骤序号、工具名、结局、耗时，外加后端挑出来的安全短参数（词形、反馈档位），不带整句与返回正文
- 工具链 trace 上屏：助手气泡下方按调用顺序排一条过程时间线（动作 + 词条 + 结局 + 耗时，按 ok/miss/error 着色）；工具轮先于第一段文字到达时先建空气泡显示「正在处理…」，不再等模型开口才看到动作。`safeToolArgs` 只放行短词与档位，长句、原始 JSON 不下发前端
- 实测（真实链路，DeepSeek）：问 `look` 的用法 → 先 `event: tool {"name":"lookup_word","outcome":"ok"}`，再正常流式回答；问 `serendipity`（词表里没有）→ `outcome: miss`，模型自己解释；闲聊「周末一般干嘛」→ 没有 tool 事件。`/api/metrics` 里 `tools: { total: 2, byOutcome: { ok: 1, miss: 1 } }`
- 生词本两个工具：`save_vocab`（词 + 出处原句 + 可选出处备注）与 `list_vocab`（按时间倒序取 N 条，默认 10、上限 50）。出处句子必填——没语境的词条复习时用不上，所以缺句子时工具不硬存，而是回填一句让模型补齐
- 存储：Prisma 7 + `@prisma/adapter-pg`，一张 `vocab_entries` 表，`(session_id, word, language)` 复合唯一，保存走 upsert（重复说「记一下 look」只更新出处）；没配 `DATABASE_URL` 时自动用进程内存实现，两个实现的对外行为一致（同词去重、时间倒序、每会话 200 条上限）
- 存储抽象 `VocabStore`：工具只认 `save / list`，换存储不动工具；`kind` 字段与启动日志说明现在存在哪
- 会话 id 落到 localStorage：刷新页面不再换 id，生词本按 id 归属才找得回来；服务端 `getOrCreate` 遇到不认识的 id 就按它建空会话（原来会另生成一个新 id，等于把词丢了）
- 数据库连不上只打 error 日志、不拦启动；工具失败由 `ToolsService` 兜成 observation，聊天与朗读不受影响
- 实测（真实链路，DeepSeek，未配库=内存存储）：同一 sessionId 下「存 borrow」→ `save_vocab ok`，「我存过什么」→ `list_vocab ok` 且答出 borrow；换新 sessionId 问同一句 → `list_vocab miss`，模型如实说列表是空的；`/api/metrics` 里 `tools.byTool: { save_vocab: 1, list_vocab: 2 }`
- 工具选择评测拆两半：离线 `eval/tool-pipeline.spec.ts`（脚本化假模型 + 真注册表，`npm test` 会跑，不花钱）钉住「执行 → 回填 → 记账 → 出错兜底 → 轮数用尽给兜底」；真实跑批 `npm run eval:tools`（13 条用例，`eval/tool-cases.ts` + `eval/tool-judge.ts`）判「该调时调对了 / 不该调时忍住了 / 参数合规 / 没出错 / 没漏工具痕迹」，工具轮之后顺带再判一次回复结构
- `mark_reviewed` 已纳入工具选择评测：新增 known / unknown 两条复习闭环用例（带历史上下文 + seed 词条），判分器校验 `result` 只取 `known / unsure / unknown`，泄漏词表与禁止清单同步补上；跑批脚本接入第 4 个工具，工具轮上限对齐服务层默认 3 轮
- 跑批基线（DeepSeek `deepseek-chat`，旧 11 条 × 1 次，加入 mark 用例之前）：工具五项判据全 100%；总体 91%（10/11），唯一失败是「我存过哪些词」——读到两条词条但用祈使句收尾，没有追问
- mark 两条真实冒烟（DeepSeek，各 1 次）：2/2 主动触发 `mark_reviewed`、outcome ok、参数合法，工具轮后回复结构全过；样本仅 2，未扩样。模型把「想不起来」落档为 `unsure` 而非 `unknown`，判分器只认枚举合法性、不细判档位语义，这一处留人工读报告
- 判分器修了一处误杀：句子以引号里的例句收尾（`Try saying this: "Could I get a latte, please?"`）会被当成一次追问，现在先把成对引号段剔掉再判；改完用旧报告回放复核，提示词批次分数不变（98%）
- 生词本界面：页头书形图标打开右侧抽屉，列出本会话存过的词（词、语种标签、掌握度标签、保存时间、出处句子、出处备注）；掌握度三档用标签区分（新词 / 复习中 / 已掌握），复习过的词条另起一行显示复习次数与最近复习时间。`GET /api/vocab?sessionId=…&limit=…` 是只读接口，缺 id 返回 400 `vocab_session_required`、非法 id 返回 400 `vocab_session_invalid`（只允许字母数字与 `-_.`，上限 120 字），`limit` 默认 50、上限 200；内存存储时抽屉里挂一条黄色告警「后端一重启，这些词就没了」
- pgvector 语义复习：`save_vocab` 保存时顺带把「词 + 出处句」嵌成向量写进 `embedding` 列；`list_vocab` 新增 `topic` 参数，传了就按 `<=>` 余弦距离排序取词，回填里带 `matchedBy: 'topic' | 'recent'`。没传 `topic`、没配向量服务、词条没嵌过、检索 SQL 报错，一律退回按时间取，并附一句 `topicNote` 说明
- 向量服务是可插拔的 OpenAI 兼容 `/embeddings` 客户端（`EmbeddingService`）：`EMBEDDING_BASE_URL` / `_API_KEY` / `_MODEL` / `_DIMENSIONS`（默认 1024）/ `_SEND_DIMENSIONS`（默认 0）/ `_TIMEOUT_MS`（默认 8000）。缺配置、超时、HTTP 失败、返回空向量、维度与 `vector(1024)` 不符，全部返回 `null` 并打 warn，**从不抛错**
- 维度截断是按需开启的：`EMBEDDING_SEND_DIMENSIONS=1` 才会在请求体里带 `dimensions`（智谱 `embedding-3`、OpenAI `text-embedding-3-*` 需要它才能输出 1024 维）；天然定维的模型（智谱 `embedding-2`、硅基流动 `bge-m3`）保持 0，避免上游把多余参数当非法字段直接 400
- 语义检索的内存实现用余弦相似度排序，Postgres 实现走 `$queryRaw` 的 `ORDER BY embedding <=> $1::vector`，两者都跳过没有向量的词条
- 实测（本地假向量服务 + 编译产物直接调工具）：存 `latte`（出处「咖啡店点单」）与 `deadline`（出处「项目会议」）后，`topic: "点咖啡"` 返回 `matchedBy: "topic"` 且 `latte` 排第一；不带 topic 返回 `matchedBy: "recent"` 且按保存时间倒序。假服务没起来时自动退回 `recent` + `topicNote`，没有任何异常抛出
- **真库已联调（Supabase Postgres 17.12 + pgvector 0.8.2）**：连接走 Supavisor 连接池（`aws-1-ap-southeast-2.pooler.supabase.com:5432`，悉尼区），直连域名只有 AAAA 记录、本机没有 IPv6，用不了。两条迁移已落库：`20261204231739_init_vocab` 建表并带 `CREATE EXTENSION IF NOT EXISTS vector`，`20261204232300_embedding_hnsw_index` 建 `USING hnsw (embedding vector_cosine_ops)` 索引
- 真库实测：存 `latte` / `deadline` 各返回 `storedIn: "postgres"`、`semantic: true`；重复存 `latte` 只更新出处不新增；查库确认两行 `vector_dims(embedding) = 1024`；`list_vocab` 带 `topic: "点咖啡"` 返回 `matchedBy: "topic"` 且 `latte` 在前。整条链路（存词 + 两次查询 + 一次嵌入调用）3.9 秒
- 连接延迟：首次查询 2.0 秒（含 TLS 握手），热查询 188–245 ms；`list_vocab` 带 topic 的工具耗时 330–509 ms（含一次智谱 embedding 调用，模型 `embedding-2`，1024 维）
- `GET /api/vocab?sessionId=…` 从真库读回两条，`storage: "postgres"`；后端启动日志依次出现「向量检索已启用：embedding-2（1024 维）」「生词本存储：Postgres」「Postgres 已连接」
- 会话与材料落库：`sessions` / `messages` 两张表，材料挂在会话行上（一个会话一份，不拆表）；只存解析后的正文与文件名 / 类型 / 上传时间，原始 PDF/docx 二进制不落库。`SessionStore` 接口 + 内存 / Prisma 两个实现，没配 `DATABASE_URL` 退回内存，对外行为一致
- 历史截断留在服务层：单会话 40 条上限，store 只按指令裁剪；空闲清理从原来的 2 小时改成「90 天未活跃才清」，服务层每小时最多扫一次，避免每次请求都跑 `deleteMany`
- 材料读取接口：`GET /api/files/material/:sessionId` 读回挂着的材料（文件名、类型、正文、上传时间），会话不存在或材料已清空返回 `material: null`
- Prisma 客户端提为共享 `DatabaseModule`：生词本与会话存的是同一个 `PrismaService` 连接池，不再各自 new 一个客户端
- 真库实测（Supabase，重启后端后验证）：同一 `sessionId` 聊两轮后重启，追问「我叫什么、早上喝了什么」能答出上文（Lin、latte）；上传 txt 材料重启后 `GET /api/files/material/:sessionId` 仍读得到正文与文件名；未知 sessionId 返回 `material: null`，不报错
- 上下文滚动摘要：最近 12 条原话保留；更早的对话合并进 `sessions.summary`（迁移 `20261205130000_session_summary`），发请求顺序是「主 system → 摘要 system 消息 → 最近原话 → 本轮问题」。摘要由一次短 `chat()` 调用生成（温度 0.2、maxTokens 200、不带工具），失败只回退旧摘要或纯窗口，不挡正常回复；`resetTurns` 一并清空摘要，旧消息仍留在 `messages` 表备查
- 重算基准：`summary_up_to` 记录上次摘要已吸收的过时对话条数，又攒够 4 条新过时对话才重算一次，避免摘要落地后每轮都多一次模型调用；老数据摘要在但没有基准标记时，先按当前过时条数打底，不立刻重算（迁移 `20261205131000_summary_up_to`）
- 真库实测（Supabase）：直接塞 16 条历史，早期 4 条带「名字 Lin、爱好 pottery」事实；追问名字与爱好能从摘要答出，摘要落库为 3 条英文事实要点；再跟一句闲聊未触发重算（基准标记仍为空、旧摘要保留），回复仍带着 pottery 上下文。单测覆盖选窗、批次触发、基准判定、builder 有/无摘要形态、摘要失败回退旧摘要（`compaction.spec.ts` / `chat.prompt.spec.ts` / `chat.service.spec.ts` / `session.store.spec.ts`）
- 复习编排链：生词本词条带掌握度（new / reviewing / mastered、复习次数、最近复习时间），新增 `mark_reviewed` 工具按 `known / unsure / unknown` 回写；复习是「取词 → 带练 → 回写」的短链，工具轮默认提到 3 轮，离线断言钉住跨两轮串联。详见下面「复习编排链（已完成）」一节
- 复习链显式状态机（`chat/review-plan.ts`，纯函数）：复习意图进入 `fetch → drill → record → done`，按阶段收紧可执行工具——取词阶段不能先回写，回写阶段不再开放取词；空本 / 取词失败直接收尾不硬走，查词不改变阶段。非复习对话停在 `idle`，工具不被收紧。阶段随 `tool` 事件下发，前端时间线按「取词 / 带练 / 回写」打标签；意图识别是各语种粗关键词匹配
- 情景角色扮演：会话挂一张情景卡（内置 5 张或自由文本自定义），随会话落 `sessions.scenario` JSON 列，重启按会话读回；`POST /api/chat/scenario` 开启 / 切换 / 回到自由对话。有情景时系统提示追加对手角色、跨轮维持情景、朝目标推进、不跳出角色描述情景等规则，语言与纠错规则仍生效。`POST /api/chat/wrapup` 读历史生成 3 句以内小结（练了什么、1–2 个薄弱点、一条下一步建议），只读历史、不写回会话上下文。前端页头情景下拉、头像区情景徽标、控制栏「练习小结」按钮；小结气泡独立样式，不重播、不翻译
- 自定义情景与落库：`startScenario` 支持 `custom` 自由描述，纯函数 `buildCustomScenario` 合成一张自定义卡（描述即背景，角色中性占位），不再调模型拆解；情景卡经 store 写入会话行，内存 / Prisma 两实现对齐，`free: true` 清空。真库冒烟：自定义卡写入 `scenario` 列、报告接口读回标题、`free` 清空后读回 null，测试会话已清理
- 通用编排 planner（`chat/planner.ts`，纯函数）：把复习状态机抽成「计划步骤」模型——`free` 不收紧工具，`review` 走「取词 → 带练 → 回写」骨架，按步骤放行合法工具、失败提前收尾；对外仍沿用 `idle/fetch/drill/record/done` 阶段线格式，前端时间线标签不变。计划目前是按意图识别的静态骨架，不是模型当场生成的步骤清单
- 外部 HTTP 工具示例 `lookup_online`：插件口挂一个走公开词典 API 的真实网络工具，6 秒超时、404 按 miss 回填、上游 5xx / 超时抛错由 `ToolsService` 兜成 error observation，对话不中断；上游地址可用 `DICTIONARY_BASE_URL` 覆盖。离线单测打桩 `fetch` 不触网；本机直连公开词典 API 超时，真实联网链路未在本机冒烟
- 工具轨迹随助手消息落库：`messages.toolCalls` JSON 存本轮步骤（序号、工具名、结局、耗时、计划阶段、安全短参数），内存 / Prisma 两实现读回一致；真库冒烟查词一条，读回的助手消息 `toolCalls` 完整，用户消息为空。历史回放接口与前端刷新后恢复留到复盘报告单元
- 不熟词条反哺提示词：`pickWeakWords` 从生词本排除已掌握词条，按「越新越薄弱、复习次数越少越薄弱」取前 3 条，作为轻提醒写进系统提示（相关时轻提一句，不整本念、不变成词汇测验）；生词本读失败退回空清单，不挡正常对话。纠错类别（时态/冠词/介词等）画像暂未做——需要模型先回结构化纠错标签再聚合
- 练习复盘报告：`GET /api/chat/report?sessionId=…` 从会话历史与落库 `toolCalls` 现算轮次（user / assistant / total）、工具分布（byTool / byOutcome / total）、情景标题与不熟词条；汇总逻辑收进纯函数 `buildReport` 离线断言。会话缺失返回 404 `chat_session_not_found`，缺 id / 非法 id 返回 400 `chat_session_required` / `chat_session_invalid`。前端 `ReportPanel` 抽屉（页头柱状图标）展示轮次、工具结局分布与不熟词条，只读、不改上下文；小结文本不进报告，掌握度变化曲线未做

## 当前对外能力

- 语种：English / 日本語 / 한국어 / Français / Deutsch
- 大模型：访客自带（五家白名单）；站点 `.env` 配了 Key 则作为兜底，访客不填也能用
- 工具：`lookup_word` 查词（本地词表 30 条，英日韩法德）、`save_vocab` 存生词、`list_vocab` 复习时取回生词（可传 `topic` 按语义挑）、`mark_reviewed` 按认得/不熟/想不起回写掌握度、`practice_scenario` 取一张内置情景角色扮演卡片、`lookup_online` 在线词典查英语词条（走外部 HTTP）；只有流式对话带工具
- 工具注册表走插件口：工具统一实现 `AgentTool`，模块用工厂把实例汇成 `AGENT_TOOLS` 数组注入 `ToolsService`；新增工具只动工具类 + 模块登记，注册表、参数解析、错误兜底、指标记账都不改
- 情景角色扮演：页头可从 5 张内置情景卡切换，或输入自由文本自定义情景（或回到自由对话），Buddy 按对手角色跨轮陪练；控制栏可随时生成一段练习小结。情景卡随会话落库、重启读回；小结仍不持久化，刷新即丢
- 生词本：按会话归属，会话 id 存在浏览器 localStorage，刷新后仍能找回；配了 `DATABASE_URL` 落 Postgres（Prisma 7），没配就是内存存储、重启即丢。页面右侧抽屉可直接看列表
- 会话历史与材料：配了 `DATABASE_URL` 落 Postgres，后端重启后同 `sessionId` 能接着上文练、材料仍在；没配库走进程内存，重启即丢
- 语义检索：配了 `EMBEDDING_*` 就按话题挑词（pgvector / 内存余弦），没配就按时间倒序，行为完全一致只是挑法不同
- 材料：txt / pdf / docx，单文件 5MB
- 浏览器：推荐 Edge（语音识别走微软服务）

## 已知限制

- 不配 `DATABASE_URL` 时会话历史与材料仍是内存存储、重启即丢；配了库才落 Postgres。材料只存解析正文，原始文件不入库，重启后拿不回二进制，只能重新上传
- 摘要只留 3–6 条跨轮事实要点，细节会丢；摘要是派生缓存，重算失败时与旧消息短期不一致。长对话的 token 随「最近 12 条原话 + 一段摘要」线性增长，不是全量历史；摘要漏记的早期事实模型就看不到
- 中文未对外开放：面向学中文的用户的界面语言与纠错口径还没设计，不能只翻开关
- 拉丁字母材料无法区分英 / 法 / 德，只在跨文字体系时判定语种不一致
- 材料语种按字符占比判定，中英各半的混排材料结果可能摆动，暂未按段落取众数
- 法德人称只做了提示词层面的收紧，模型是否稳定守住 tu / du 需要真实调用才能确认，尚未验证
- 日语回复里引用的中文跟汉字同形，判不出是外来文字，仍由日语音色念
- 引用被剔除后可能留下悬空词（如 "so you said right?"），靠提示词让回声靠句尾来规避，前端不做语法修补
- 流式朗读按「句」切，不按字：第一句成型前仍然安静，长句要等它说完标点才开口；真正的逐字流式需要能流式合成的云端 TTS
- 指标只在进程内存里，重启清零、多实例各算各的；要长期留存得接 Prometheus 或落盘
- 指标面板只是快照的展示：没有历史曲线，关掉页面就什么都没有；令牌填错时会停在「需要令牌」，得手动重试
- 回退链只覆盖站点自己的密钥：配了哪几家就试哪几家，没有「自动发现可用厂商」这回事
- 首字前重试会让用户多等一轮退避（最多 3 秒）；超时类失败会吃掉整次预算，实际很难走到第二家
- 没有记录重试与回退到日志以外的任何地方：前端看不到「刚才换过厂商」，出问题只能翻服务端日志；语气突变时用户也不知道发生了什么
- 语音识别与朗读的真实听感只能人工验证；无头浏览器拿不到麦克风，流式同理：类型检查与断句断言能保证解析逻辑，页面上贴字、滚动、撤气泡、边流边念只能人工看
- 限流的倒计时同理：`retryAfterMs` 的解析和禁用条件是代码可读的，但「倒数、禁用、到点恢复」这一串只能人工在页面上点一遍（无头浏览器没有麦克风，触发不了对话）
- 译文是额外一次 LLM 调用，只在点击时发起、不预取；译文仅存前端内存，刷新页面即丢失
- 访客密钥明文放在 localStorage，共用电脑需要手动「清除已保存的 Key」；没有账号体系，换设备要重填
- 限流是按 IP 的内存桶：多实例部署时每个实例各算各的，真实总量是 N 倍；同一出口 IP（公司、学校、运营商 NAT）后面的人共用一个桶，会互相影响
- 限流只保证「别被刷穿」，不区分访客密钥和服务端密钥：用自己 Key 的人也被同样限速，因为他们占的是同一份 CPU 和带宽
- 前端冷却只认「本标签页收到的 429」：多标签页共用同一 IP 时，一边被拦、另一边照旧能点，会再撞一次；正确做法是让所有标签页共享冷却（BroadcastChannel 或后端下发剩余额度）
- 没有请求频率限制以外的防滥用：没有验证码、没有黑名单、没有按天配额
- 提示词只按 DeepSeek 的实际表现调过（人称、回声、长度），换 Kimi / 通义 / GLM / OpenAI 后的遵守度未实测
- 评测只覆盖「能从文本稳定看出来」的契约（语种、句数、问句个数、提示标签、人称代词）；纠错准不准、回声够不够短、语气像不像人只能读报告原文人工看
- 评测有已知假阳性：德语句首大写的 Sie 一律算违规、句中反问一律算第二个追问，读分时要知道这两处是严判
- 评测样本量小（17 条 × 3 次），单条用例的百分比波动大，只适合看趋势和定位短板，不适合当发布闸门
- 缺密钥时不会自动弹面板，入口只有引导卡片的按钮和页头设置按钮两处
- 工具只有流式这条路径有：`POST /api/chat/message` 只回一段文本，拿不到 `tool_calls`，那条路仍是不带工具的普通对话
- 词表只有 30 条，命中率低；查不到时靠模型自答，答案质量就交回给模型本身（会编的时候也会编）
- 工具轮各算各的预算：最坏耗时接近「轮数 × `LLM_BUDGET_MS`」，长材料 + 两轮查词时会明显变慢
- 过程时间线只挂在当前这条助手消息上，刷新或重开页面后不保留；跨会话的工具轨迹还没存，`/api/metrics` 里也只有聚合快照、没有单次会话的完整步骤回放
- 工具调用只实测了 DeepSeek；Kimi / 通义 / GLM / OpenAI 的 function calling 遵守度与流式 `tool_calls` 分片方式差异未验证
- 只测了英文查词，日韩法德的真实触发率与 `word` 参数是否带助词（如「눈치가」）尚未验证
- 「该不该调工具」目前没有任何离线断言，只有人工问两句看有没有 `tool` 事件；正解是主线第 3 项的工具选择评测
- 会话 / 消息表只在小批量真库验证过（两轮对话 + 一次材料上传，重启读回）：长历史、并发写、消息量上来后的索引表现都没压测；时区与 `createdAt` 排序除单测外只验过少量数据
- 生词本界面是只读的：能看列表、不能手动新增 / 删除 / 标「已复习」，也没有分页与搜索，超过 50 条（`limit` 默认值）得自己改参数才看得到后面的
- 数据库在悉尼区（ap-southeast-2），跨境往返约 130 ms：热查询 188–245 ms，写词多一次往返。要更快就得重建项目并选新加坡；现阶段生词本一次查十几行，这点延迟用户感知不到
- 连接必须用 Supavisor 池地址，且要带 `?sslmode=require&uselibpqcompat=true`：直连域名只有 IPv6（本机没有），而 pg 8.16 之后把 `sslmode=require` 当作 `verify-full`，Supavisor 的证书链是自签的，不带 `uselibpqcompat=true` 会报 `self-signed certificate in certificate chain`
- Supabase 免费项目会休眠：闲置一段时间后第一次连接要多等几秒（冷启动），期间请求会慢或超时一次，重试即可
- 真库只验证过 pgvector 这一条路：`<=>` 检索在 2 行数据上跑通，HNSW 索引已建但没有数据量能证明它被用上（几十行时规划器大概率走顺序扫描）
- 向量是「词 + 出处句」一起嵌的，不是只嵌词：出处换了向量就重算。好处是能按场景召回，代价是同一个词换个例句就可能换个邻居
- 嵌入模型没有指定厂商，实现只走 OpenAI 兼容协议；换到 768 / 1536 维的模型要同时改 schema 与 `EMBEDDING_DIMENSIONS` 并重跑迁移，已存向量全部作废。DeepSeek 没有 `/embeddings` 接口，它的 key 用在这里无效
- 向量化在 `save_vocab` 里同步进行，有 8 秒超时：向量服务慢会让「存词」这一步变慢（但失败只是词条没向量，词还是存进去了）
- 「按话题挑」只按向量距离取前 N 条，没有相似度阈值：生词本里一条都不相干时也会把最不相干的那几条端上来，模型看得出现在是 `matchedBy: 'topic'` 但看不出「其实都不太相关」
- 会话 id 是客户端自己带上来、服务端照单全收的，没有鉴权：知道别人的 id 就能读别人的生词本。生词本只放练习词汇这种低价值数据，等有了登录再换成用户 id
- 内存实现每会话 200 条上限、超出直接丢弃；Prisma 实现没有这个上限，两边行为并不完全一致（只保证「单测覆盖的那几条」一致）
- 两轮工具之后提示词的句式约束会松：实测出现过一句回复里两个问句（要求是每轮只追问一句），提示词层面没兜住，也没断言
- 工具选择评测 13 条、单次跑：工具五项判据全 100% 说明「这四类该不该调」没踩坑，证明不了模型在边界情况（用户说「随便聊聊」却又问了个词义）上也稳；引用数字前要用 `EVAL_REPEAT=3`；mark 两条只跑过 1 次
- 工具评测只跑过 DeepSeek；各家 function calling 的触发倾向差别不小，换厂商要重跑
- `list_vocab` 之后模型偶尔用祈使句收尾（`try making a sentence with…`）而不追问，属于「恰好一个追问」这条契约的真失守，暂未修提示词
- 本地词表只有 30 条，日语 6 条覆盖极窄：评测里「注文」查不到，走的是 `miss` + 模型自答，所以口语料里「查词」和「模型本来就会」混在一起，分数没法区分
- 情景卡已随会话落库，但前端刷新后还没有「拉取当前情景并回显徽标」的入口，重启后界面上暂不显示上次选过的情景；内置卡匹配靠关键词，没命中退回日常闲聊；自定义卡的角色与目标是中性占位，没有按描述精细拆解；小结只读历史、不写回上下文，刷新页面即丢；情景目标是否达成的进度自检尚未做
- `lookup_online` 依赖外部词典 API 可达：本机直连公开词典超时，真实联网链路没在本机冒烟；上游不可达时工具走 error observation 兜底，对话仍能继续。它返回英文释义与音标，不是中文释义；换词典源要保证响应结构一致（条目数组、`meanings[].definitions[0].definition`）
- 工具轨迹虽已落库：复盘报告接口能按会话汇总已落库的轨迹，但前端刷新后还没有「拉历史并重放旧轮次时间线」的入口，页面上暂时看不到旧轮次的过程时间线；报告也只给聚合快照，不提供单步回放
- 复盘报告不含当次小结原文与掌握度变化：小结仍是独立模型生成、不写回会话上下文，刷新即丢；报告只列当前最不熟的存词，不展示复习次数 / 档位的前后变化曲线
- 弱点画像目前只聚合掌握度信号（不熟词条）；纠错类别画像（时态、冠词、介词、人称等）没做——回复里的提示是自由文本，没有结构化标签可解析，要先改提示词让模型回类别标签，再做聚合

## 下一步：工具调用与多步编排（主线）

产品定位是「拿它找 agent 应用开发的工作」，这一块是简历主料，优先级高于持久化与扩样。

### 已落地的六单元路线（全部完成并提交）

1. ~~**打通 agent loop（一个工具）**~~：`runAgentLoop()` 纯函数 + 流式 `tool_calls` 分片回填，见「已完成」agent loop 几条
2. ~~**生词本（两个工具 + 状态）**~~：`save_vocab` / `list_vocab` + Postgres/Prisma 存储 + 内存回退 + 会话 id 持久化
3. ~~**工具选择的离线评测**~~：离线管路断言 + 真实跑批 `npm run eval:tools`
4. ~~**通用编排 planner**~~：`chat/planner.ts` 把复习状态机抽成「计划步骤」模型（静态意图骨架，非模型当场生成）
5. ~~**外部 HTTP 工具示例**~~：`lookup_online` 走公开词典 API，超时/404/5xx 兜底；另有工具轨迹落库、不熟词条反哺、复盘报告、情景深化（见下面各专节）
6. ~~**复盘报告 + 情景深化**~~：`GET /api/chat/report` 聚合快照；自定义自由文本情景 + 情景卡随会话落库

### 下一批候选（按推荐顺序，每个可单独提交）

**A. 刷新恢复 + 历史轨迹回放（先做，闭环缺口）**
- 现状：工具轨迹、情景卡、历史消息都已落库，但前端刷新后没有拉历史的入口，旧轮次过程时间线与上次情景徽标看不到。
- 落点：会话初始化时按 `sessionId` 拉回历史消息与每条助手消息的 `toolCalls`，重绘字幕与过程时间线；顺带回显当前情景。后端若缺「读回整会话」的只读接口，补一条（复用 `SessionService.find`）。
- 验收：刷新页面后历史字幕、工具步骤时间线、情景徽标都能恢复；单测覆盖历史拼装与轨迹读回。

**B. 结构化纠错标签 → 错因画像反哺**
- 现状：弱点画像只聚合掌握度信号（不熟词条）；时态/冠词/介词/人称等纠错类别没做，因为回复提示是自由文本、无法解析。
- 落点：先改提示词让模型在纠错时回结构化类别标签（如 `tense / article / preposition / pronoun`）；后端按会话聚合出错因分布，作为轻提醒写进系统提示。
- 验收：单测钉住标签解析与聚合；反哺口径沿用不熟词条那条「轻提一句、不整本念、不变成测验」。

**C. planner 升级为模型生成计划（主线深度）**
- 现状：编排计划是按意图识别的静态骨架，不是模型当场生成的步骤清单。
- 落点：复杂任务让模型先产出步骤清单，编排层跟踪「进行到第几步 / 哪步失败」；情景目标是否达成就挂在这条线上（顺带补遗留的「目标进度自检」）。
- 注意：先确认第二条多步工作流稳定后再抽，避免为假想调度模型绑死 loop。

**D. 工具选择评测扩样 + 边界用例**
- 现状：已有离线管路断言 + 真实跑批骨架，样本小、边界情况少。
- 落点：补「闲聊却问词义」等边界用例，扩重复次数，给出工具触发/忍住的通过率趋势；判分器只判机械可验项，语义留给报告原文。

### 历史遗留欠账

- pgvector：真库已联调（Supabase，迁移、存词、`<=>` 检索、智谱 `embedding-2` 实测通过）。剩下：① 数据量太小，HNSW 索引是否被规划器用上看不出来；② 语义质量只用两个词验过，要存一二十个不同场景的词再看。
- 工具评测：`mark_reviewed` 两条只跑过 1 次，未按 `EVAL_REPEAT=3` 扩样；只测过 DeepSeek，各家 function calling 遵守度未验证。

## 会话与材料持久化（已完成）

- 表：`sessions`（材料挂会话行，一个会话一份）+ `messages`（外键 `ON DELETE CASCADE`）；迁移 `20261205120000_sessions_messages`。因为 `init_vocab` 迁移后来被手工改过，`migrate dev` 会要求 reset，远端库不能 reset，所以这条迁移手写 SQL 后走 `migrate deploy` 应用
- 存储：`SessionStore` 接口 + `MemorySessionStore` / `PrismaSessionStore`，令牌 `SESSION_STORE` 单独放 `session.tokens.ts`（避开 ESM 循环引用）；`PrismaService` 从生词本模块提为共享 `DatabaseModule`，两个存储共用一个连接池
- 服务层：40 条历史截断、90 天空闲清理留在 `SessionService`，store 只负责读写；新增 `GET /api/files/material/:sessionId` 读回材料
- 验收（真库 + 重启实测）：聊两轮后重启后端，同 `sessionId` 追问能答出上文；上传材料重启后仍读得到；未知会话返回 `material: null`。单测覆盖两实现口径、90 天清理、历史截断（`session.store.spec.ts` / `session.service.spec.ts` / `files.service.spec.ts`）
- 遗留：历史全量拼进提示词的问题已由后续「上下文压缩」单元解决（见下面一节）

## 上下文压缩（已完成）

- 方案（取舍见 `docs/decisions.md` 两条）：滚动摘要。最近 12 条原话保留；更早的对话合并进 `sessions.summary` 一段事实摘要，发请求时排在主 system 之后、最近历史之前。摘要由一次短 `chat()` 调用生成（温度 0.2、maxTokens 200、不带工具），攒够 4 条新过时对话才重算；失败回退旧摘要，不挡回复
- 落地：`chat/compaction.ts` 选窗 / 批次 / 基准判定纯函数 + 摘要提示词；`buildChatMessages` 支持插入摘要 system 消息；`ChatService.prepareContext` 两条对话路径（非流式 / 流式）先压缩再拼装，摘要写回会话，失败只告警回退；`SessionStore.setSummary` 同时记基准条数，`resetTurns` 清摘要与基准
- 验收：单测覆盖选窗与批次切分、攒够批次才触发、已有摘要按新增过时条数判定、builder 有/无/空串摘要三种形态、摘要失败回退旧摘要且基准不被覆盖；真库塞 16 条历史后早期事实（Lin、pottery）能从摘要答出，再跟一句闲聊不触发重算。不配 `DATABASE_URL` 时内存实现走同一套接口与纯函数，行为一致

## 复习编排链（已完成）

- 掌握度落库：`vocab_entries` 加 `status`（new / reviewing / mastered）、`review_count`、`last_review_at`（迁移 `20261205140000_vocab_review_status`，手写 SQL 走 `migrate deploy`）；`VocabStore.markReviewed` 内存 / Prisma 两实现对齐，状态机抽在 `vocab/review.ts` 共用
- 新工具 `mark_reviewed`：按 `known / unsure / unknown` 推进或回退掌握度、累加次数、记最近复习时间；词不在本里算 miss 不编造；`list_vocab` 把掌握度一起带回来
- 编排补强：工具轮默认从 2 提到 3（硬上限仍 4），够走「取词 → 补义 → 回写」；离线管路断言钉住 `list_vocab → mark_reviewed` 跨两轮串联、前两轮 observation 逐轮回填；提示词写清复习短链：先取至多两个最生疏的词带练，练过的才回写，不整本念出来
- 验收：单测覆盖状态机推进/回退、unsure 原地、重复保存不重置进度、两实现口径一致、工具缺参/查不到回填、loop 多轮串联与轮数兜底。真库实测：存两条词后触发复习，`list_vocab` 正常取词并带练；直接走 Prisma 存储回写，`known` 升到 reviewing、`unsure` 保持 new，次数与 `lastReviewAt` 落库正确
- 遗留：工具执行与回写路径由单测钉住；模型主动触发率已在两条 mark 评测用例上做真实冒烟（2/2 触发、参数合法），但样本仅 2，未按 `EVAL_REPEAT=3` 扩样；`known/unsure/unknown` 三档的语义映射模型偶尔会偏（想不起来落 unsure），判分器不细判。掌握度只有三档粗粒度，不记每次复习明细
- 复习状态机只覆盖这一条链，且阶段只在单次回复内有效、不跨轮持久化；意图识别靠粗关键词，没覆盖到的说法仍退回自由 loop。目前是 review 专用，没有抽成通用 planner（第二条工作流出现后再抽象）

## 情景角色扮演工作流（已完成）

- 情景卡持久化：`ChatSession` 挂 `scenario: SessionScenario | null`，经 `SessionStore.setScenario` 写入会话行；`sessions.scenario` 为 JSONB 列（迁移 `20261205150000_session_scenario`），内存 / Prisma 两实现对齐，`setScenario(id, null)` 清空。`SessionService` 不再用进程内 Map 另存情景
- 后端接口：`POST /api/chat/scenario`（可选 `sessionId` / `topic` / `custom` / `free`，`free: true` 清空情景）；`custom` 非空时由 `buildCustomScenario` 合成自定义卡，否则按关键词匹配内置 5 张卡（点咖啡 / 问路 / 面试 / 买衣服 / 日常闲聊），落空退回日常闲聊；`POST /api/chat/wrapup`（可选 `sessionId` / `language`），用温度 0.2、maxTokens 220 的短 `chat()` 出小结，不带工具
- 提示词：`buildSystemPrompt` 在有情景时追加角色扮演段落——Buddy 演对手角色、跨轮维持情景、朝情景目标推进、不跳出角色去复述情景设定；练习语种、纠错、人称等既有规则仍然生效。`buildChatMessages` 两条对话路径（非流式 / 流式）都把当前情景传进去
- 前端：`types/scenario.ts` 卡类型 + `services/scenario.service.ts` 两个调用；`App.vue` 状态 `activeScenario` / 菜单开关 / 自定义输入框 / 小结加载态，选择后写徽标，小结作为一条 `wrapup: true` 的助手消息入历史；`ChatHistory` 对小结气泡单独配色，隐藏重播与译文按钮
- 验收：后端编译 + 291 条单测全绿；前端 typecheck + 构建通过。真库冒烟：`custom` 描述合成自定义卡并写入 `scenario` 列，报告接口读回标题，`free: true` 清空后读回 null；`/api/chat/wrapup` 在空历史上返回一段英文小结。冒烟会话已用 `.local` 脚本清理
- 遗留：前端刷新后没有拉取当前情景回显的入口；情景匹配靠关键词，覆盖窄；自定义卡角色 / 目标为中性占位；小结由模型生成，不纠错、不写回上下文，刷新页面即丢；情景目标进度自检未做

## 其他候选（配套加分，排在主线之后）

1. ~~**会话与材料持久化**~~（已完成：`SessionStore` 接口 + 内存 / Prisma 两实现，材料随会话落库，90 天清理；见上面「会话与材料持久化（已完成）」）
2. ~~生词本界面~~（已完成：`GET /api/vocab` 只读接口 + 页头抽屉 `VocabPanel.vue`）
3. ~~pgvector 语义复习~~（已完成：`EmbeddingService` + `embedding` 列 + `list_vocab.topic` + 内存余弦回退；真库联调与 HNSW 索引已补）
4. 材料语种按段落统计取众数，低于阈值标为未知
5. 中文场景单独设计（用户群、界面语言、纠错口径）
6. 评测扩样：51 个样本的抽样误差有 4 个百分点，要拿来对比提示词改动就得把批次或重复次数提上去；另可补「回声够不够短」的可判据
7. 流式朗读的量：首字到开口的间隔该有数字（现在只有人工感受），顺手确认切句边界在真实回复里不切碎句子
8. 限流的冷却目前按头一次 429 给的等待时间算：多个标签页共用一个 IP，一边被冷却时另一边不知道

## 接手须知

- 开新会话先读 `AGENTS.md` → 本文件 → `git log --oneline -15`，再跑一次 `npm run check:docs`
- 本地领先 `origin/main` 若干提交，**尚未推送**；接手前先确认是不是有意为之
- `server/.env` 里可能还留着已失效的 `LLM_TIMEOUT_MS`，现在读的是 `LLM_ATTEMPT_MS` 那几项，删掉即可
- Prisma 客户端在 `server/src/generated/`（已 gitignore）：`npm install` 会跑 `postinstall` 自动生成，报找不到 `generated/prisma` 就手动 `npm run db:generate`。版本钉在 7.10.1——npm 上的 latest 是 8 的 RC，别顺手升
- 开发进程（5173 / 3000）是手工用 `cmd /c "npm run dev:server > .local\devserver.log 2>&1"` 起的，新会话不保证还在跑；清理临时进程时别误伤这两个
- 429 冷却那套（倒计时、禁用录音、到点恢复）只做过类型检查和构建，没有人工在页面上点过——首个要补的验证

## 验证方式

- 后端单测：`npm run test:server`（语种识别、提示词、会话、文件、健康检查、密钥优先级与错误码、SSE 解析与错误映射、重试分类与预算、限流令牌桶、指标聚合、评测判分器、agent 循环、词表查询、工具管路）
- 工具调用：`Invoke-WebRequest -Method Post -Uri http://localhost:3000/api/chat/stream -Body '{"text":"What does look mean?","language":"en"}'`，响应里出现 `event: tool` 且 `outcome: ok` 就说明通了；再问一句闲聊确认没有 `tool` 事件
- 生词本：同一 `sessionId` 先发 `{"text":"Please save the word 'borrow' with the sentence 'Can I borrow your pen?'"}`，再发 `{"text":"What words have I saved?"}`，第二次应看到 `tool list_vocab outcome=ok` 且回答里只有 borrow；换个 `sessionId` 重发第二句，应变成 `outcome=miss`。存几条后打开页头书形图标，抽屉里能看到词、时间与出处
- 语义复习：配好 `EMBEDDING_*` 后存两个不同场景的词（如 `latte` / `deadline`），再发 `{"text":"复习一下点咖啡的词","language":"en"}`，`event: tool` 里 `list_vocab` 应带上 `matchedBy: topic` 且先取到 `latte`；不配 `EMBEDDING_*` 时同一句话仍能工作，只是变成按时间倒序（`matchedBy: recent` + `topicNote`）
- 数据库：`cd server && npm run db:generate`（无需连库）→ 配好 `DATABASE_URL` 后 `npm run db:migrate`（迁移文件里已含 `CREATE EXTENSION IF NOT EXISTS vector` 与 HNSW 索引，不用手工补）→ `npm run db:studio` 直接看 `vocab_entries`。没配库时**预期**是内存存储，日志里会写明
- 会话持久化：同一 `sessionId` 走 `/api/chat/stream` 聊两轮 → 重启后端 → 再问一句涉及上文的话，回复应接得上；上传材料后重启，`GET /api/files/material/:sessionId` 仍返回正文与文件名。远端库别用 `migrate reset`（清现有数据）；`init_vocab` 迁移后来被手工改过，`migrate dev` 会检测到漂移并要求 reset，这种情况把新迁移 SQL 手写进目录后用 `migrate deploy` 应用
- 云库连接串（Supabase）：`postgresql://postgres.<ref>:<密码>@aws-1-<区域>.pooler.supabase.com:5432/postgres?sslmode=require&uselibpqcompat=true`。密码里的 `@`、`:` 要做百分号编码；用直连域名 `db.<ref>.supabase.co` 在只有 IPv4 的机器上会 `ENOTFOUND`
- 提示词评测：`npm run eval`（真实调用，需 `server/.env` 配好密钥；详见 `server/eval/README.md`）
- 工具选择评测：`npm test` 里的 `eval/tool-pipeline.spec.ts` 是免费的管路断言；`npm run eval:tools` 才是真实跑批（比 `npm run eval` 贵，每条至少两轮调用），报告写在 `server/eval/reports/*-tools.json`
- 前端类型：`cd client && npm run typecheck`（必须带 `-b`；直接 `vue-tsc --noEmit` 因为 tsconfig 是 solution 风格，一个文件都不检查）
- 文档新鲜度：`npm run check:docs`（落后超过 10 个提交会报错）
- 新项目初始化清单：`docs/templates/new-project-init.md`（可复制到别的项目）
- 真实对话：`server/.env` 配好 `LLM_API_KEY` 后直接调接口或页面说话
- 指标：`curl http://localhost:3000/api/metrics`（配了 `METRICS_TOKEN` 就带上 `?token=`），或打开页面点页头柱状图标 / 直接访问 `/?metrics=1`
- 无界面验证：CDP 驱动 Edge 无头实例，注入文件、读 DOM 文案、截图
- 设置面板与首屏引导：临时目录起一个不配 Key 的实例（`PORT=3100`）+ 临时 vite 配置指过去，Edge CDP 截桌面 / 390px / 深色，并提交一次错误 Key 验证 401 文案