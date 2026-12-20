# Storyloom 设计共识（grill-me 结论，2026-12-20）

无限画布式 AI 分镜/出片工具，对标 LibTV 交互。本地优先、自用，晚上挂机跑 Colab 队列。底层复用 `explore-colab/experiments/minimax-h3` 已跑通的 Job 契约。

实施计划见 [plan.md](./plan.md)。

## 决策总表

| #   | 主题       | 决策                                                                                                    |
| --- | ---------- | ------------------------------------------------------------------------------------------------------- |
| Q1  | 名字       | **Storyloom**，npm scope `@storyloom/*`                                                                 |
| Q2  | 运行形态   | 本地优先：Web 前端 + 本机 Hono 服务，spawn Python 适配器；单用户，只监听 127.0.0.1，无登录              |
| Q3  | 代码位置   | 新建独立 repo，explore-colab 继续当实验场                                                               |
| Q4  | 画布       | React Flow（`@xyflow/react`），节点内部用 shadcn 组件                                                   |
| Q5  | 画布粒度   | 一集（Episode）一块画布；角色库是跨项目全局侧栏，拖入即生成**引用**节点                                 |
| Q6  | MVP 节点   | 角色、分镜（Shot）、图片、视频（保留历史版本）                                                          |
| Q7  | 生成能力   | MVP 只接 Colab H3 视频适配器；图片手动上传；适配器接口留扩展位                                          |
| Q8  | 并发       | 串行：同时 1 个 GPU 会话，排队镜头打包成批；并发数是配置项，默认 1                                      |
| Q9  | 连线语义   | 连线即数据：角色→分镜 = `ref_images`（ref2va）；图片→分镜 = `ref_image`（i2v）；mode 自动推断，可手改 |
| Q10 | Python     | 拷贝到 `adapters/colab-h3/`，新增 `--events` 输出 JSON Lines 进度事件；原版不动                         |
| Q11 | 持久化     | SQLite + Drizzle 分表；画布布局 JSON 存在 episode 上；资产放 `~/.storyloom/assets`                      |
| Q12 | 工具链     | `~/Projects/storyloom`，**bun** workspaces，不用 turbo；mise 管 bun/python 版本                          |
| Q13 | 进度反馈   | SSE 推送；视频节点显示状态；底部全局队列面板（余额、当前会话）                                          |
| Q14 | 队列启动   | 「生成」= 入队；「开始跑」/「自动开跑」；跑批期间复用会话接着跑新批次，空闲 5 分钟后 `colab stop`       |
| Q15 | 安全网     | 单镜重试 1 次后标红跳过；GPU 回退链 L4 → A100；每次开跑设 CU 预算上限                                   |
| Q16 | 角色形象   | 一个角色多张带标签的形象图，其中一张为默认；连线时可选用哪张                                            |
| Q17 | 布局       | 左：项目/分集树 + 角色库；中：画布；右：属性面板；底：队列面板                                          |
| Q18 | 导入导出   | 导入 01/02 项目并自动布局；可导出 job.json                                                              |
| Q19 | 参数继承   | Project（风格前缀/后缀 + 默认参数）→ Episode 覆盖 → Shot 只写内容；右侧预览最终 prompt                  |
| Q20 | 崩溃恢复   | 启动时把 running 任务放回队列，并 stop 孤儿 Colab 会话                                                  |
| Q21 | 里程碑     | M1 骨架 → M2 导入导出 → M3 队列 + 适配器 + SSE → M4 拼接/剧本/图片生成                                  |

## Repo 结构

```
storyloom/
├── apps/web/            # Vite + React + shadcn (Base UI) + @xyflow/react
├── apps/api/            # Hono on bun + Drizzle (bun:sqlite) + 队列调度 + SSE
├── packages/shared/     # zod schema / 类型（含 Job 契约、事件协议）
└── adapters/colab-h3/   # Python：run_job.py / remote_worker.py / allocate.py（加 --events）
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

- **Character**（全局）：名字、设定、穿搭描述；`CharacterImage`：标签、文件、是否默认。
- **Project**：风格前缀/后缀、默认参数（width/height/length/steps/fps/gpu）。
- **Episode**：可覆盖默认参数；`canvas` JSON（节点坐标、连线、视口）。
- **Shot**：prompt 正文、mode、seed、length 覆盖。
- **Generation**：某次生成的参数快照 + 产物 mp4 + 状态；视频节点展示所选的当前版本。
- **Task / Run**：队列项和一次 Colab 会话（GPU、CU 消耗、预算上限、状态）。

## 任务流程

```mermaid
sequenceDiagram
    participant W as Web 画布
    participant S as Server
    participant P as adapters/colab-h3
    participant C as Colab GPU
    W->>S: 生成（入队）
    S-->>W: SSE queued
    S->>S: 开跑：打包 queued → job.json
    S->>P: spawn run_job.py --events [--reuse-session]
    P->>C: colab new（L4→A100 回退）/ setup / render
    P-->>S: JSONL: alloc / shot_start / shot_done(path) / cu
    S-->>W: SSE 状态 + 视频地址
    S->>S: 有新任务 → 复用会话；空闲 5 分钟 / 超预算 → colab stop
```

## 暂不做（M4 之后）

拼接节点（stitch.py）、剧本 → LLM 拆分镜、Gemini 图片生成、多适配器、通知推送、多用户。
