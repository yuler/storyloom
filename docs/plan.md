# Storyloom 实施计划

> 写给后续接手的新会话。设计决策见 [design.md](./design.md)，所有决策都已确认，不要重新讨论；遇到 design.md 没覆盖的问题，先问用户。

## 背景与参考来源

- 已跑通的出片流水线在 `/Users/yule/Explore/explore-colab/experiments/minimax-h3/`：
  - `run_job.py`：本机编排（`colab new` → 上传 → setup → 逐镜 render → 每镜 `colab download` → `finally colab stop`），参数有 `--out-dir`、`--reuse-session`、`--keep-session`。
  - `remote_worker.py`：在 Colab 上装 ComfyUI、下载权重、提交 workflow。
  - `allocate.py`（GPU 分配）、`stitch.py`（ffmpeg 拼接，M4 才用）、`term.py`（彩色日志）。
  - Job 契约：`job.json` = `{ gpu, session, defaults{width,height,length,steps,fps}, shots[{id, mode: t2v|i2v|ref2va, prompt, seed, ref_image?, ref_images?, length?}] }`，图片路径相对 job.json 所在目录。
- 样例项目（M2 导入用）：`projects/01-rainy-night-warmth/`、`projects/02-koufuju-niulanshan/`（含 `refs/avatars/*` 真人头像、`refs/char_*.png` Q 版形象、`refs/shotNN.png` 首帧、`storyboard.md` 角色表）。
- 背景文档：`explore-colab/docs/minimax-h3-roadmap.md`、`docs/minimax-h3-mode-mixing.md`。
- 环境：bun 1.4.x、mise、python3 都已安装，`colab` CLI 已鉴权（`colab usage` 可用）。

## 约定

- 先在本 repo 建 `AGENTS.md`，沿用 explore-colab 的规则：只在用户要求时才提交；提交标题格式 `emoji [scope] 主要改动`；不加 agent trailer；单个文件不超过 5,000 tokens；Markdown 表格要对齐。
- 每个里程碑结束：跑通验收项，更新本文件的勾选状态，然后停下来让用户验收。
- 保持简单：不加 turbo、状态管理库能不用就不用（React Flow 自带 store + TanStack Query 管服务端数据）。

## M1 骨架：画布与持久化

目标：能建项目、分集、角色，在画布上摆放并连接 4 种节点，刷新后数据还在。

- [x] **1.1 初始化 monorepo**：`git init`；根 `package.json` 声明 bun workspaces（`apps/*`、`packages/*`）；`mise.toml` 固定 bun 和 python 版本；`.gitignore`；`AGENTS.md`；`README.md`。
- [x] **1.2 packages/shared**：zod schema 和类型，包括 Character/CharacterImage/Project/Episode/Shot/Generation/Task/Run、Job 契约（与 explore-colab 的 job.json 兼容）、参数继承函数 `resolveShot(project, episode, shot)`（拼接风格前缀/后缀并合并默认参数），附单元测试（`bun test`）。
- [x] **1.3 apps/api**：Hono on bun；Drizzle + `bun:sqlite`，数据目录 repo root `storage/`（`db.sqlite`、`assets/`，提交进 git 以便多机同步），用环境变量 `STORYLOOM_HOME` 覆盖；用 drizzle-kit 生成迁移；只监听 `127.0.0.1`。
  - REST：characters（含形象图上传，可设默认）、projects、episodes（含 `PUT /episodes/:id/canvas` 保存画布 JSON）、shots、assets 上传和静态访问。
- [x] **1.4 apps/web**：Vite + React + TS；用 shadcn 初始化 **Base UI** 版本（先查 shadcn 官方文档里 Base UI 的初始化方式，不要用默认的 Radix）；Tailwind；TanStack Query；开发时 Vite 把 `/api` 代理到 api。
- [x] **1.5 布局**：左侧栏两个 tab（项目 → 分集树 / 角色库），中间画布，右侧属性面板，底部可折叠的队列面板（M1 先放占位）。
- [x] **1.6 画布**：`@xyflow/react`，4 种自定义节点：
  - 角色节点：引用全局 Character，显示所选形象图；
  - 图片节点：上传图片，生成 Asset；
  - 分镜节点：prompt 摘要、mode 标签、seed；
  - 视频节点：播放器 + 版本切换（M1 用假数据）。
  - 连线规则：角色→分镜、图片→分镜、分镜→视频，其余连接拒绝；mode 按连线自动推断（有图片连线 → i2v，有角色连线 → ref2va，都没有 → t2v），手动改过的以手动为准。
  - 从角色库拖到画布生成角色节点；画布变动防抖后保存（`PUT canvas`）。分镜节点的增删要同步到 shots 表。
- [x] **1.7 属性面板**：分镜（prompt 正文、mode、seed、length、预览最终 prompt）、角色（设定、穿搭、形象图管理）、Project/Episode 默认参数和风格前缀/后缀。

**M1 验收**：`mise run dev` 同时启动 web 和 api；建一个项目和一集，拖入 2 个角色、1 张图片、2 个分镜并连线；刷新页面后布局、连线、字段都还在；`mise run test` 通过。

## M2 导入导出 job.json

- [ ] **2.1 导入脚本** `apps/api/scripts/import-explore.ts <project-dir>`：读 `job*.json` 和 `refs/`，建 Project 和 Episode（每个 job 文件一集，或者让用户指定）、Shot、Asset。从 `refs/avatars/` 和 `refs/char_*.png` 建 Character：同名角色合并，图片分别标为「真人头像」「Q 版定妆」。从 prompt 里提取公共前缀/后缀（如「无背景音乐」）写入 Project 的风格设置（提取不出来就留空）。
- [ ] **2.2 自动布局**：分镜按顺序网格排列，角色放左侧一列，图片放在对应分镜左边，生成连线。
- [ ] **2.3 导出**：`GET /episodes/:id/job` 把当前 episode 解析成 job.json，并把引用的图片一起打包（目录或 zip），产物要能直接喂给原版 `run_job.py`。

**M2 验收**：导入 02-koufuju 后，画布上能看到 5 个角色和全部分镜；导出的 job.json 与原文件对比，shots 的 prompt、mode、ref 在语义上一致。

## M3 队列 + Colab 执行器 + SSE

决策变更（2026-12-21）：不再拷贝 Python 适配器，改为 `packages/colab`（TS）重写本机编排，`remote_worker.py` 原样放 `remote/`；api 进程内调用，事件走回调，取消走 `AbortSignal`。生成的 mp4 不进 git（`storage/assets/*.mp4` 已忽略）。

- [x] **3.1 packages/colab**：`runJob`（GPU 回退链、上传、setup、逐镜渲染并下载、单镜失败不中断整批、超 CU 预算中止、`finally` 一定 `colab stop`）；`ColabBackend` 接口 + 真实 CLI 后端 + dry-run 后端（`ffmpeg` 现生成假 mp4）；CLI：`bun run --cwd packages/colab colab <job.json> [--dry-run]`；事件类型在 `packages/shared`（`run_start` / `alloc` / `phase` / `shot_start` / `shot_done` / `shot_error` / `cu` / `run_end`）。
- [x] **3.2 队列模型**：`generations`（带参数快照）、`tasks`、`runs` 表；入队时把提示词（含风格前缀/后缀）、参数、首帧图或角色参考图冻结进 Generation；job 的镜头 id 用 Generation id。
- [x] **3.3 调度器**（`apps/api/src/queue/`）：「生成」= 入队；「开始跑」把全部 queued 打包成一个 job，同一时刻只允许一个 Run（再点返回 409）；成片移入 `storage/assets/` 并写回 Generation；停止/超预算后未跑的任务回到队列；启动时 `recover()` 把 running 任务放回队列。
- [x] **3.4 SSE + 界面**：`GET /api/events` 推完整快照；队列面板（余额、阶段、GPU、已用 CU、预算输入、开始/停止、移出队列）；分镜节点「生成」、画布「批量生成本集」、视频节点按 Generation 显示状态/版本并可播放。
- [x] **3.5 测试**：dry-run 覆盖批次、GPU 回退、单镜失败、预算、中止、缺参考图；api 覆盖入队、跑批、失败、409/400、崩溃恢复。`STORYLOOM_COLAB_DRY_RUN=1 mise run dev` 可离线演示整条链路。
- [ ] **3.6 真实 Colab 验收**：对第 1 集入队 2 镜（`L4,A100`、预算 20 CU），画布实时显示进度并可播放，结束后 `colab sessions` 无残留，CU 记录在 Run 上。真实跑之前先征得用户同意（会花 CU）。
- [x] **3.7 常驻 Session 与 Web/CLI 打通**（2026-12-21 共识）：
  - `packages/colab` 导出 Session 原语（`listSessions`、申卡+预热 `fl2va`、`ref2va` 按需补下、在已有会话上渲染、释放会话）并支持 dry-run；CLI 补充 `--keep-session` / `--reuse-session`。
  - `apps/api` 重构调度器为常驻 Session + 自动消费队列：启动自动同步 `colab usage` + `colab sessions`（接管 `storyloom-*`、展示并可结束外部会话）；Session 级 CU 预算熔断；30 分钟空闲自动关机（渲染暂停、入队/渲染/手动延长重置）；拆分「停止渲染」与「结束 Session」。
  - `apps/web` 底部栏常驻显示余额/速率/Session 状态/GPU/空闲倒计时，提供 GPU 选择、预算、创建/结束 Session、停止渲染、延长 30m、刷新与未授权提示。

## M4 扩展（每项单独排期，开始前和用户确认）

- 拼接节点：多个视频节点按顺序连接，调用 `stitch.py` 出成片。
- 剧本节点：写剧本，用 LLM 拆成分镜列表和 prompt。
- 图片生成：Gemini 图片 API 生成首帧和角色形象图。
- 更多视频适配器、完成后通知。

## M5 CLI、Agent SKILL 与不可逆操作确认（2026-12-22 共识）

- [x] **5.1 共享同步与实时刷新**：把分镜→画布排布逻辑抽到 `packages/shared`，API 新增 `POST /api/episodes/:id/storyboard/sync`；复用 `/api/events` SSE 增加 `data_changed` 事件，API 增删改后通知 Web 自动 invalidate TanStack Query。
- [x] **5.2 Web 端不可逆确认**：基于现有 Base UI `Dialog` 封装统一 `ConfirmDialog`，覆盖项目/分集/角色/角色图/分镜节点删除，以及已有数据时的覆盖操作（AI 重新生成分镜草稿、重新生成角色提示词、画布覆盖同步、结束 Colab Session）。
- [x] **5.3 `apps/cli`**：TypeScript + Bun CLI，全量覆盖现有 API 资源子命令（`health`/`project`/`episode`/`shot`/`character`/`asset`/`queue`/`session`/`generation`）；非 TTY 自动 JSON、TTY 人类可读、`--json` 强制 JSON；支持 `--file`/`-`；不可逆操作在 TTY 交互确认、非 TTY 默认拒绝需 `--yes`。附自动化测试。
- [x] **5.4 SKILL 与一键安装**：新增 `skills/storyloom/SKILL.md`（含 AI Agent 操作规范与不可逆命令先征询用户确认硬规则）；`mise.toml` 新增 `cli:test`/`cli:typecheck`/`cli:build`/`cli:install`（编译至 `~/.local/bin/storyloom` 并软链 SKILL 至 `~/.agents/skills/storyloom`）。
- [x] **5.5 同步不丢视频、漏的补插入**（2026-12-22）：`storyboard/sync` 的 replace 按 ID 合并——草稿 `syncedShotId` 仍存在的分镜原地保留（有视频的不动，没视频的只用草稿刷新字段，排队任务不丢）；草稿里有而库里没有的新建并按镜号补回画布空位；草稿里没有且没视频的才删除，画布上指向已删分镜的节点一并清理。CLI 确认提示列出删除/保留项。
- [x] **5.6 队列可删等待中、可清除已完成**（2026-12-22）：`DELETE /api/queue/tasks/:id` 支持已被批次认领但未开始的任务，渲染循环跳过已删镜头；`POST /api/queue/tasks/clear-finished` 把 done/failed 任务标记 `dismissed` 从面板隐藏（保留历史）；CLI 新增 `queue clear-finished`。
