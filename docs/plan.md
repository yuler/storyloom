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
- [x] **1.3 apps/api**：Hono on bun；Drizzle + `bun:sqlite`，数据目录 `~/.storyloom/`（`db.sqlite`、`assets/`），用环境变量 `STORYLOOM_HOME` 覆盖；用 drizzle-kit 生成迁移；只监听 `127.0.0.1`。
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

## M3 队列 + Colab 适配器 + SSE

- [ ] **3.1 adapters/colab-h3**：从 explore-colab 拷贝 `run_job.py`、`remote_worker.py`、`allocate.py`、`term.py`，新增 `--events <path|->`，输出 JSON Lines 事件（彩色日志照常输出到 stderr）：

  | event        | 字段                                   |
  | ------------ | -------------------------------------- |
  | `run_start`  | `cu_before`                            |
  | `alloc`      | `gpu`, `attempt`, `ok`, `error?`       |
  | `phase`      | `name`（setup/comfy_start…）, `sec`    |
  | `shot_start` | `shot_id`                              |
  | `shot_done`  | `shot_id`, `path`, `sec`               |
  | `shot_error` | `shot_id`, `error`                     |
  | `run_end`    | `cu_after`, `cu_used`, `status`        |

  同时支持 GPU 回退链（如 `--gpu L4,A100`）。先用一个只有 1 镜的 job 手动跑通，确认事件完整。
- [ ] **3.2 队列模型**：Task（关联 Generation：queued/running/done/failed/skipped，带 attempts）、Run（一次 Colab 会话：gpu、cu_used、budget、status、session 名）。
- [ ] **3.3 调度器**（api 内的单例循环）：
  - 「生成」= 给 Shot 新建 Generation，并加一个 queued 的 Task；
  - 「开始跑」或开启「自动开跑」时：把当前所有 queued 任务打包成一个 job.json，spawn 适配器；跑完如果队列里又有任务，就用 `--reuse-session --keep-session` 接着跑下一批；空闲 5 分钟后 `colab stop`；
  - 单镜失败自动重试 1 次，仍失败就标 failed 跳过；
  - 累计 CU 超过本次预算：不再接新批次，并关闭会话；
  - 启动恢复：running 状态的任务改回 queued；`colab sessions` 里不属于当前 Run 的 storyloom 会话一律 stop。
  - 产物从适配器输出目录移到 `~/.storyloom/assets/`，写入 Generation。
- [ ] **3.4 SSE**：`GET /events`，推送 task、run 状态和余额。前端视频节点显示 排队中/分配 GPU/渲染中/完成/失败，完成后可以直接播放；队列面板显示余额、当前会话、GPU、本次已用 CU、预算输入框、开始/停止按钮、自动开跑开关。
- [ ] **3.5 测试**：适配器加 `--dry-run`（不连 Colab，按时序输出假事件和假 mp4），用它测调度器的批次、复用会话、重试、预算、崩溃恢复逻辑。

**M3 验收**：先用 dry-run 跑通全部调度逻辑；再在真实 Colab 上对导入的 02 项目入队 2 镜，画布实时显示进度，出片可以播放，结束后 `colab sessions` 里没有残留会话，花费的 CU 记录在 Run 上。真实跑之前先征得用户同意（会花 CU）。

## M4 扩展（每项单独排期，开始前和用户确认）

- 拼接节点：多个视频节点按顺序连接，调用 `stitch.py` 出成片。
- 剧本节点：写剧本，用 LLM 拆成分镜列表和 prompt。
- 图片生成：Gemini 图片 API 生成首帧和角色形象图。
- 更多视频适配器、完成后通知。
