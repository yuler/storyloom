# Storyloom 设计共识（grill-me 结论，2026-12-20）

无限画布式 AI 分镜/出片工具，对标 LibTV 交互。本地优先、自用，晚上挂机跑 Colab 队列。底层复用 `explore-colab/experiments/minimax-h3` 已跑通的 Job 契约。

实施计划见 [plan.md](./plan.md)。

## 决策总表

| #   | 主题       | 决策                                                                                                                                                                                                                                                                                                         |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q1  | 名字       | **Storyloom**，npm scope `@storyloom/*`                                                                                                                                                                                                                                                                      |
| Q2  | 运行形态   | 本地优先：Web 前端 + 本机 Hono 服务，进程内调用 `@storyloom/colab`；单用户，只监听 127.0.0.1，无登录                                                                                                                                                                                                         |
| Q3  | 代码位置   | 新建独立 repo，explore-colab 继续当实验场                                                                                                                                                                                                                                                                    |
| Q4  | 画布       | React Flow（`@xyflow/react`），节点内部用 shadcn 组件                                                                                                                                                                                                                                                        |
| Q5  | 画布粒度   | 一集（Episode）一块画布；角色库是跨项目全局侧栏，拖入即生成**引用**节点                                                                                                                                                                                                                                      |
| Q6  | MVP 节点   | 角色、分镜（Shot）、图片、视频（保留历史版本）                                                                                                                                                                                                                                                               |
| Q7  | 生成能力   | MVP 只接 Colab H3 视频适配器；图片手动上传；适配器接口留扩展位                                                                                                                                                                                                                                               |
| Q8  | 并发       | 串行：同时 1 个 GPU 会话，排队镜头打包成批；并发数是配置项，默认 1                                                                                                                                                                                                                                           |
| Q9  | 连线语义   | 连线即数据：角色→分镜 = `ref_images`（ref2va）；图片→分镜 = `ref_image`（i2v）；mode 自动推断，可手改                                                                                                                                                                                                        |
| Q10 | Colab 执行 | `packages/colab`（TS）重写本机编排，`remote_worker.py` 原样放 `remote/`；进程内回调事件，带 dry-run                                                                                                                                                                                                          |
| Q11 | 持久化     | SQLite + Drizzle 分表；画布 JSON 在 episode 上；资产放 `storage/`（图片提交进 git，生成的 mp4 不进）                                                                                                                                                                                                         |
| Q12 | 工具链     | `~/Projects/storyloom`，**bun** workspaces，不用 turbo；mise 管 bun/python 版本                                                                                                                                                                                                                              |
| Q13 | 进度反馈   | SSE 推送；视频节点显示状态；底部全局队列面板（余额、当前会话）                                                                                                                                                                                                                                               |
| Q14 | 会话与队列 | 手动「创建 Session」（申卡 + 同步预热 ComfyUI 与 `fl2va` 权重快速 Ready；`ref2va` 权重改为异步懒加载，仅当渲染批次含 `ref2va` 镜头时由远端后台独立进程预取，纯 `i2v` 剧集不下载，带文件锁防并发重复下载，未完成或失败则首个 `ref2va` 镜头按需等待/兜底）；Session 就绪时点「生成」立即串行开跑；支持「停止渲染」保留会话与「结束 Session」释放 GPU；空闲 10 分钟自动停机（底部倒计时可追加加时），「完成后自动结束」默认打开并持久化到 SQLite，队列清空后立即释放 Session，触发后仍保持该偏好        |
| Q15 | 安全网     | 单镜失败不中断整批；GPU 回退链默认 `L4 → A100`（底部可选单卡）；Session 级 CU 预算上限（默认 20 CU，可改或留空不限，超预算自动结束 Session）                                                                                                                                                                 |
| Q16 | 角色形象   | 一个角色多张带标签的形象图，其中一张为默认；连线时可选用哪张                                                                                                                                                                                                                                                 |
| Q17 | 布局       | 左：项目/分集树 + 角色库；中：画布；右：属性面板；底：队列面板                                                                                                                                                                                                                                               |
| Q18 | 导入导出   | 导入 01/02 项目并自动布局；可导出 job.json                                                                                                                                                                                                                                                                   |
| Q19 | 参数继承   | Project（风格前缀/后缀 + 默认参数）→ Episode 覆盖 → Shot 只写内容；右侧预览最终 prompt                                                                                                                                                                                                                       |
| Q20 | 崩溃恢复   | 启动时把 running 任务放回队列；调用 `colab sessions` 检测本机活跃会话，`storyloom-*` 自动接管显示，其他外部会话展示并支持一键结束                                                                                                                                                                            |
| Q21 | 里程碑     | M1 骨架 → M2 导入导出 → M3 队列 + 适配器 + SSE → M4 拼接/剧本/图片生成 → M5 CLI + Agent SKILL + 不可逆确认                                                                                                                                                                                                   |
| Q22 | CLI 架构   | `apps/cli`（TypeScript + Bun），复用 `@storyloom/shared`；`bun build --compile` 编译单文件二进制安装为 `~/.local/bin/storyloom`；默认连 `http://127.0.0.1:17321`（支持 `STORYLOOM_API_URL` / `STORYLOOM_API_PORT` / `--api-url`）；全量覆盖 API 资源子命令                                                      |
| Q23 | CLI I/O    | `stdout` 非 TTY 自动输出 JSON，TTY 默认人类可读摘要，支持 `--json` 强制 JSON；复杂数据（storyboard/canvas/长文本）支持 `--file` 与 stdin (`-`)                                                                                                                                                               |
| Q24 | 不可逆确认 | CLI 删除/覆盖操作：TTY 交互提示 `y/N`，非 TTY 默认拒绝并列出受影响摘要，需 `--yes` 放行；Web 端封装统一 `ConfirmDialog` 覆盖所有删除及已有数据时的覆盖操作（重生成分镜/角色提示词、画布覆盖同步、结束 Session）                                                                                              |
| Q25 | 画布同步   | 分镜草稿排布逻辑抽到 `packages/shared`，新增 `POST /api/episodes/:id/storyboard/sync`，Web 与 CLI (`storyloom episode sync-canvas`) 共用                                                                                                                                                                     |
| Q26 | SKILL/刷新 | Agent SKILL 源码放 `skills/storyloom/SKILL.md`（强制要求调不可逆命令前先问用户确认再传 `--yes`），`mise run cli:install` 一键装二进制并软链到 `~/.agents/skills/storyloom`；复用 `/api/events` SSE 推送 `data_changed` 让 Web 秒刷新                                                                         |
| Q27 | 造型贯穿   | 角色资产按职责拆分：`avatar`/`real` 不参与分镜与视频生成；`portrait`（定妆照）锚定脸部/表情/画风，`outfit`（服装照）锚定穿搭。造型按 `Character 默认 → Project 默认（常驻角色与默认定妆/服装）→ Episode 覆盖（分镜策划选装）→ Shot 单镜换装（可选）` 继承；DeepSeek 读取本集所选服装，Gemini `i2v` 同时喂「定妆照+服装照」，画布/H3 `ref2va` 按「角色+服装」建节点并默认每人 1 张（优先服装照，无则定妆照） |
| Q28 | 分镜画布统一 | 单一数据源：`shots` 表新增 `sortOrder`、`imagePrompt`，成为每个镜头的唯一数据源；`episodes.storyboard_json` 精简为集级策划元数据（不再重复存 `shots[]`）；首帧图与出场角色/造型以画布连线（`image → shot`、`character → shot`）为准。顶部提供平级「画布 / 分镜」视图切换，双向实时一致，移除手动「同步到画布」按钮与 CLI `sync-canvas`；DeepSeek 重新生成分镜时保留已有视频的镜头，其余直接替换并实时更新画布；启动迁移自动合并旧 `storyboard_json` 分镜，分集包兼容旧包 |
| Q29 | 项目级基础素材 | 新增项目级基础视觉素材库（`project_assets` + `project_asset_images`），分三类：`scene`（场景/地点）、`prop`（道具）、`element`（标志/特效/载具等特殊元素）。归属项目级、剧集级勾选引用，支持多版本图片与默认主图；生成分镜时 DeepSeek 克制联动提取核心跨镜素材（优先复用已有素材、只增不删、并绑定各镜 `projectAssetIds`），同时提供独立「AI 提取/补充素材」与「一键批量复制待补图素材 Gemini Prompt」；关键帧参考图统一顺延编号（`图 1~N` 角色 → `图 N+1~M` 场景/道具/元素）自动打包；浏览器插件新增「项目素材」回传目标（支持按剧集过滤待补图优先）；MVP 暂不新增画布节点；同步补齐 CLI、Agent SKILL 与分集导出/导入包兼容 |
| Q30 | 单项目聚焦侧栏、插件同步与统一 Logo | 左侧栏改为单项目聚焦：左上角「项目切换器」支持切换/新建项目与进入「全部项目」大厅页（默认记住上次打开的项目直接进入）；项目内左侧栏分区展示「分集列表」「本项目角色（可拖入画布）」「项目素材」「项目设置」，底部常驻全局「全局角色库」「用量统计」；统一采用项目内子页面路由（`/projects/:pid/episodes/:eid`、`/projects/:pid/characters/:cid`、`/projects/:pid/assets`、`/projects/:pid/settings`）。角色沿用「歌单与曲库」模型：统一存全局角色库，新建项目时默认展开选角并支持快捷新建，项目内新建自动入库并关联、移出仅解绑不删库；分集策划只展示本项目角色（含快捷添加/新建客串入口与启动自动回填老项目角色兼容）；API 补齐 `POST /api/characters` 的 `projectId` 与 `POST/DELETE /api/projects/:id/cast`，同步更新 CLI 与 SKILL。浏览器插件同步改为「项目优先」：Header 放置新 Logo + 项目选择器，下方切换「分镜 \| 素材 \| 角色」，角色下拉按「本项目角色」+「其他全局角色」分组；全套统一为深靛蓝→紫罗兰几何叠层 Storyloom Logo（插件 16/32/48/128 PNG、Web Favicon 与侧栏品牌图标） |
| Q31 | 可选云存储与云端 SQLite | 零配置默认全本地（`storage/db.sqlite` + `storage/assets/`）；数据库与对象存储通过环境变量**各自独立开关**（配置不全时启动即报错 fail-fast）。数据库云端模式接入 **Turso (libSQL)** 远端直连（`@libsql/client/web` + 异步 Drizzle）；对象存储云端模式基于 Bun 原生 `Bun.s3` 实现 S3 兼容 `AssetStore`（首选 Cloudflare R2 免流出费，改环境变量可无缝切换阿里云 OSS / 腾讯云 COS），R2 为唯一真源 + `.tmp/cache/` 按需本地 LRU 缓存（供 ffmpeg/Colab/导出包使用），访问默认私有桶短期预签名 URL 302 重定向、可选 `S3_PUBLIC_URL` 走公开域名。`runs`/`tasks` 增加 `machineId`（默认主机名），崩溃恢复仅接管本机遗留任务防多机互杀；提供幂等双向迁移命令 `storyloom storage push/pull`（带 `--dry-run`），`/api/health` 与 `storyloom health` 暴露当前 DB/Asset 后端状态 |
| Q32 | 步数、台词节奏与尾帧接力长镜头 | 保持 MiniMax H3 8-step Turbo LoRA 甜点步数（`i2v=8` / `ref2va=4`）；分镜时长引入有台词下限兜底（`≥5s`，按 `ceil(汉字数/3.5 + 1.2s)` 上限 10s）并向上对齐 H3 `17k+5` 帧网格；成片拼接默认转场由 `fade` 改为硬切 `none`；Shot 新增轻量 `continueFromPrev` 标记支持 16~30s「尾帧接力长镜头」（策划期默认相邻段共用同一张 Gemini 交接关键帧，精修期提供 Web 视频节点与 CLI `shot extract-last-frame` 一键抽尾帧设为下镜首帧或新建续段），拼接时接力切点强制 0s 硬切并裁去下段首帧 1 帧避免交接停顿 |
| Q33 | 镜头审片工作流                 | 双层状态：`shots` 新增 `reviewStatus`（`unreviewed`/`ok`/`needs_rerun`/`pending`）、`reviewNote`、`reviewUpdatedAt`；`generations` 新增 `note`、`discardedAt`（软作废，折叠隐藏/不参与成片/可恢复，支持一键清理释放存储）、`completedAt`。顶部新增平级「画布 \| 分镜 \| 审片」剪辑台式工作区（上方大屏预览不自动/不循环播放、支持单/双屏对比与 `Space` 播停、`←/→` 跳过切镜、`1/2/3` 打标 + 右侧审片备注/Prompt/AI 按备注优化/入队 + 底部全宽横向滚轮时间线按顺序展示全部镜头缩略图、状态色标与筛选进度）；画布 `VideoNode` 底部常驻一键快捷打标按钮（OK/重跑/待定），`ShotNode` 展示折叠备注摘要，底栏支持状态筛选高亮；重跑完成自动切新版本预览并挂「新版本待复审」角标，标 OK 可选一键「采纳当前版并作废其余旧版」；入队快照备注到新版本并展示在队列；合成成片排除已作废版本并提醒未 OK 镜头（支持勾选跳过）；同步补齐 CLI、Agent SKILL 与分集导出包 |
| Q34 | 10 分钟真人竖屏短剧架构        | 面向 9:16 竖屏微短剧（540p 直出、超分留作独立后处理）与单集 10 分钟（80–120 镜）规模，正式引入 `Scene`（场次）层级（`Episode → Scene → Shot`，老项目启动自动迁移包裹为默认 1 场且单场隐藏场次栏）；AI 分镜升级为两阶段流水线（剧本/大纲先拆 5–8 场，再逐场生成 15–25 镜分镜）；关键帧继续走 Gemini 网页 + 浏览器插件并按场次过滤；维持单 Colab Session 串行并强化按场入队与断点续跑；新增项目级「真人竖屏短剧」模式（锁定全 `i2v` 防换脸、反塑料感摄影与快切构图）；`stitch` 补齐跨场拼接、单镜 `loudnorm` 音量归一化、按场 BGM 挂轨（含人声 ducking）与 9:16 安全区字幕。详见 [live-action-10min-plan.md](./live-action-10min-plan.md) |
| Q35 | ⌘K / Ctrl+K 快速操作面板       | 基于 `cmdk` + `@base-ui/react` `Dialog` 实现完整工作台命令面板，采用外部 store（`useCommandPaletteStore`）管理开关态与分层上下文注册表以保证 `WorkspaceLayout` 零额外重渲染；capture 阶段全局监听 `⌘K`/`Ctrl+K`（输入框内可用；自动收起 `?` 快捷键帮助与 `G P` 项目切换下拉，不打断新建/确认/拼接等业务弹窗）；左侧栏 `ProjectSwitcher` 下方固定搜索条并在侧栏折叠时于 `SidebarExpandButton` 旁提供迷你搜索图标；根列表按确定性顺序分组（当前集视图切换 → 当前视图上下文操作 → 当前项目分集 → 跨项目分集[仅搜索时出现] → 全部项目 → 钻取与新建 → 页面导航与全局开关），跨集跳转保持当前视图；内置 4 个二级钻取子页（切换场次、搜索角色、修改当前镜头审片状态、批量加入渲染队列）并复用 `ShortcutToken` 展示现有快捷键 |

## Repo 结构

```
storyloom/
├── apps/web/            # Vite + React + shadcn (Base UI) + @xyflow/react
├── apps/api/            # Hono on bun + Drizzle (bun:sqlite) + 队列调度 + SSE
├── apps/cli/            # Bun + TS CLI（编译单文件二进制 storyloom，供人类与 AI Agent 使用）
├── packages/shared/     # zod schema / 类型（含 Job 契约、事件协议、分镜画布排布）
├── packages/colab/      # TS：runJob（GPU 回退/事件/dry-run）+ remote/remote_worker.py（跑在 Colab 上）
└── skills/storyloom/    # 给 AI Agent 使用的 CLI SKILL（软链至 ~/.agents/skills/storyloom）
```

## 数据模型

```mermaid
erDiagram
    Character ||--o{ CharacterImage : has
    Project ||--o{ Episode : has
    Episode ||--o{ Shot : has
    Shot }o--o{ CharacterImage : "ref_images (ref2va)"
    Shot }o--o| Asset : "ref_image (i2v)"
    Shot ||--o{ Generation : versions
    Generation }o--|| Task : "queued as"
    Task }o--o| Run : "batched into"
```

- **Character**（全局）：名字、设定、穿搭描述、Gemini 角色设定图提示词（DeepSeek 生成 1 条 Q 版 Live2D 风格单张角色设定图 Prompt，含全身定妆、表情与服装/配饰细节）；`CharacterImage`：类型 `kind`（`reference` 参考图最多 3 张 / `portrait` 定妆照 / `detail` 细节图）、标签、文件、是否默认。Storyloom 只处理文字，不调用图片 API：参考图由用户带到 Gemini，生成的图再按类型上传回来。
- 角色节点可勾选多张图作为分镜的 `ref_images`（每个分镜合计最多 4 张，超出时在分镜属性里提示）。
- **Project**：风格前缀/后缀、默认参数（width/height/length/steps/fps/gpu）。新建项目时自动创建默认「第 1 集」，单集项目零额外步骤。
- **Episode**：可覆盖默认参数；`canvas` JSON（节点坐标、连线、视口）；`storyboard` JSON（AI 分镜策划草稿：故事概要、目标时长、可选分镜数、出场角色、DeepSeek 生成的各镜 `imagePrompt` + `videoPrompt` 与回传首帧图绑定）。分集内置「AI 分镜策划」面板：一键复制全部或单镜 Prompt 到 Gemini 生成 16:9 独立首帧图，支持批量/单镜回传并同步到画布自动排布节点与连线（有首帧图自动切 `i2v`）。
- **Shot**：prompt 正文、mode、seed、length 覆盖。
- **Generation**：某次生成的参数快照 + 产物 mp4 + 状态；视频节点展示所选的当前版本。
- **Task / Run**：队列项和一次 Colab 会话（GPU、CU 消耗、预算上限、状态）。

## 任务流程

```mermaid
sequenceDiagram
    participant W as Web 画布
    participant S as Server
    participant P as packages/colab
    participant C as Colab GPU
    W->>S: 生成（入队）
    S-->>W: SSE queued
    S->>S: 开跑：打包 queued → job.json
    S->>P: runJob(job, onEvent, signal)
    P->>C: colab new（L4→A100 回退）/ setup / render
    P-->>S: 事件: alloc / shot_start / shot_done(path) / cu
    S-->>W: SSE 状态 + 视频地址
    S->>S: 有新任务 → 复用会话；空闲 5 分钟 / 超预算 → colab stop
```

## 暂不做（M4 之后）

拼接节点（stitch.py）、剧本 → LLM 拆分镜、Gemini 图片生成、多适配器、通知推送、多用户。
