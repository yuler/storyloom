# 10 分钟真人竖屏短剧架构与改造清单（2027-01-01 共识）

> 本文记录「MiniMax H3 制作 10 分钟一集 9:16 真人竖屏微短剧」的 grill-me 架构共识与分阶段改造清单（P0 → P1 → P2）。
> 总设计索引见 [design.md](./design.md)（Q34）。

---

## 1. 可行性边界与 10 分钟规模估算

| 指标           | 估算值                                                     | 说明                                                            |
| -------------- | ---------------------------------------------------------- | --------------------------------------------------------------- |
| 单集时长       | 10 分钟（600s）                                            | 9:16 竖屏微短剧（`544×960`），快切 + 强情绪 + 近景特写为主      |
| 场次拆分       | 5–8 场（`Scene`）                                          | 每场 1–2 分钟、15–25 镜，保持画布与 LLM 上下文在甜点区间        |
| 总镜头数       | 80–120 镜                                                  | 单镜 3–10s（快切对白多落在 4–7s）                               |
| 关键帧出图量   | 110–160 张（每场约 20–30 张）                              | 真人短剧锁定全 `i2v` + `balanced` 多帧；继续 Gemini 网页 + 插件 |
| H3 渲染吞吐    | 约 150 次渲染（含 ~1.5x 真人重跑率），单 L4 串行约 4–7 小时 | 按场次入队或跨夜跑，放宽单 Session CU 预算上限                  |
| 成片分辨率策略 | 540p 原生直出先跑通，1080p 超分留作独立后处理              | 不在首期强耦合进 `stitch.ts`，避免拖慢成片迭代                  |

**真人写实风险控制**：
- 跨镜脸部一致性：锁定全 `i2v`（禁用 `ref2va`），靠 Gemini 真人定妆照/服装照 + 场景设定图锁图。
- 跨镜声线一致性：先沿用 H3 原生音画同步（`voiceProfile` 英文声线约束），严重漂移镜头通过审片工作区标「重跑」兜底。
- 反塑料感与肢体畸变：利用 9:16 竖屏天然偏近景/特写、单双人正反打的镜头语言，减少大场面多人复杂交互。

---

## 2. 核心设计决策

| 主题       | 决策                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------ |
| 内容层级   | 正式引入 `Scene` 表：`Episode → Scene → Shot`，每场独立 `canvasJson`、分镜与造型覆盖；`Episode` 负责整集排序与合成 |
| 老项目兼容 | 启动迁移自动为已有 `Episode` 生成默认第 1 场并挂载原 `canvasJson` 与 `shots`；仅 1 场时 UI 折叠场次栏，零额外负担  |
| 两阶段拆场 | 输入 10 分钟剧本/大纲 → 阶段 1 AI 拆 5–8 场（梗概/角色/服装/场景素材）→ 人工微调 → 阶段 2 逐场生成 15–25 镜分镜    |
| 出图工作流 | 保持「Gemini 网页 + 浏览器插件」，不接入付费图片 API；所有批处理复制与插件回传增加 `Scene` 维度筛选                |
| 算力调度   | 保持单 Colab Session 串行；强化按场次入队、断连/崩溃断点续跑、灵活 CU 预算                                         |
| 真人模式   | 项目级新增「真人竖屏短剧」预设，联动画幅（`9:16`）、模式（全 `i2v`）、摄影去塑料感提示词与快切分镜规则             |
| 成片后制   | `stitch` 补齐单镜音量归一化（`loudnorm`）、按场次/时间段挂本地 BGM（含人声压低 ducking）、9:16 竖屏安全区字幕      |

---

## 3. 目标数据模型（增量）

```mermaid
erDiagram
    Project ||--o{ Episode : has
    Episode ||--o{ Scene : "ordered scenes"
    Scene ||--o{ Shot : "ordered shots"
    Scene }o--o| Asset : "optional bgmAsset"
    Shot ||--o{ Generation : versions
```

### 3.1 新增 `scenes` 表（`apps/api/src/db/schema.ts`）

| 字段                 | 类型      | 说明                                                                 |
| -------------------- | --------- | -------------------------------------------------------------------- |
| `id`                 | `text PK` | 场次唯一 ID                                                          |
| `episodeId`          | `text FK` | 所属分集（`onDelete: cascade`）                                      |
| `sortOrder`          | `integer` | 场次顺序（0-based）                                                  |
| `title`              | `text`    | 场次标题（如「第 1 场 · 会议室摊牌」）                               |
| `summary`            | `text`    | 本场剧情梗概 / 剧本节选（作为阶段 2 分镜生成输入）                   |
| `location`           | `text`    | 场景地点与时间段（如「写字楼会议室 · 夜」）                          |
| `targetDurationSec`  | `integer` | 本场目标时长（默认 60–120s）                                         |
| `characterIdsJson`   | `text`    | 本场出场角色 ID 列表                                                 |
| `characterOutfitsJson` | `text`  | 本场角色服装覆盖（继承 Project → Episode → Scene → Shot）            |
| `projectAssetIdsJson`| `text`    | 本场关联的场景/道具/元素素材 ID 列表                                 |
| `canvasJson`         | `text`    | 本场独立画布 JSON（`{"nodes":[],"edges":[]}`），每场仅 15–25 镜      |
| `bgmAssetId`         | `text FK` | 可选本场 BGM 音频资产（`assets.id`，`onDelete: set null`）           |
| `bgmVolume`          | `real`    | BGM 基础音量（如 `0.25`，配合人声 ducking）                          |
| `transitionOut`      | `text`    | 场尾转场：`none`（硬切，默认）/ `fade_black`（0.4s 黑场气口）        |
| `createdAt/updatedAt`| `text`    | ISO 时间戳                                                           |

### 3.2 既有表变更

- **`shots`**：新增 `sceneId`（FK → `scenes.id`，`onDelete: cascade`），`sortOrder` 为场内序号；保留 `episodeId` 冗余索引便于整集查询与权限/统计聚合。
- **`projects`**：新增 `productionPreset`（如 `"general"` | `"live_action_vertical"`），控制新建项目与分镜/提示词默认行为。
- **`episodes`**：`canvasJson` 迁移至默认 `Scene`（仅作老版本导出包导入兼容）；`storyboardJson` 增加阶段 1 拆场元数据（整集剧本/大纲、总目标时长、场次规划摘要）。

---

## 4. 分阶段改造清单

### P0：突破 10 分钟结构瓶颈（`Scene` 层 + 两阶段拆场）

- [x] **P0.1 Schema、共享类型与无损启动迁移**
  - `apps/api/src/db/schema.ts`、`packages/shared/src/schemas.ts`：定义 `scenes` 表、`Scene` zod schema 与 `shots.sceneId`。
  - 启动迁移脚本：为已有无 `Scene` 的 `episodes` 自动创建「第 1 场」，搬移 `episodes.canvasJson` 并回填 `shots.sceneId`；重复执行幂等。
- [x] **P0.2 Scene REST API 与画布/分镜路由适配**
  - 新增 `/api/episodes/:episodeId/scenes` CRUD、排序 `PUT /scenes/reorder`、单场画布 `PUT /api/scenes/:sceneId/canvas`。
  - 既有镜头创建/同步/读取接口支持 `sceneId`（缺省回落至该集第 1 场，兼容旧调用方）。
- [x] **P0.3 两阶段 AI 剧本→分场→分镜流水线**
  - `apps/api/src/lib/deepseekStoryboard.ts`：
    - 阶段 1 `generateEpisodeScenes`：输入 10 分钟剧本/大纲 + 角色/已有素材 → 输出 5–8 个 `Scene` 规划 + 跨场新素材提案（`scene`/`prop`/`element`）。
    - 阶段 2 `generateSceneStoryboard`：按单个 `Scene` 生成 15–25 镜分镜，自动注入「前一场结尾摘要 + 本集已确认素材 + 本场角色服装」，彻底消除 LLM 8K/32K 截断。
- [x] **P0.4 Web 端场次切换与审片适配**
  - `apps/web/src/`：顶栏/侧栏新增场次切换条（仅 1 场时折叠精简，提供「+ 新建场次 / AI 拆场」入口）；画布与分镜视图只渲染当前 `Scene`。
  - 审片工作区支持「单场审片」与「整集连播（按场次分组/筛选）」两种视角。
- [x] **P0.5 CLI、导出包与 SKILL 同步**
  - `apps/cli`：新增 `storyloom scene list/create/update/delete/reorder/generate-storyboard` 与 `episode plan-scenes`。
  - `episodeBundleExport.ts` / `episodeBundleImport.ts`：分集包升级支持 `scenes[]`，向后兼容导入无 `scenes` 的旧包。
  - 同步更新 `skills/storyloom/SKILL.md`。

**P0 验收**：输入一份 10 分钟剧本，两阶段拆出 6 场共 ~100 镜；每场画布切换流畅无卡顿；老项目打开无感兼容；`mise run test` 通过。

---

### P1：百镜级生产效率（插件分场出图 + 队列长跑韧性）

- [x] **P1.1 关键帧批处理与浏览器插件按场次过滤**
  - Web 分镜面板与 `apps/api/src/lib/clipboard.ts`：按 `Scene` 维度一键复制「待补图首帧 / 中尾帧」Prompt。
  - `apps/extension`：分镜回传页增加 `Scene` 下拉筛选器（默认聚焦当前活跃场次、待补图优先），一次专注补齐 1 场的 20–30 张图。
- [x] **P1.2 队列按场次入队与跨夜断点续跑**
  - `apps/api/src/queue/enqueue.ts`：支持「入队当前场次未完成镜」与「入队整集未完成镜」。
  - `apps/api/src/queue/scheduler.ts`：
    - 放宽/支持无上限或按集预设 CU 预算（如 60 CU）；
    - Colab 会话因超时/抢占意外断开时，未开始与中断中的任务安全退回 `queued` 并保留明确断连原因，支持一键或配置自动重连续跑。

**P1 验收**：按场次用浏览器插件回传 25 张图无需翻找百镜长列表；模拟 Colab 断连后已跑镜头产物保留、剩余镜头可无缝续跑。

---

### P2：真人竖屏短剧专项与成片后制

- [x] **P2.1 项目级「真人竖屏短剧」预设**
  - `packages/shared/src/characterPresets.ts`：新增真人剧照/定妆摄影强化规则（实景电影布光、自然皮肤纹理、反棚拍感/反网红滤镜/反塑料感），并支持 9:16 竖屏关键帧构图指引。
  - `apps/api/src/lib/deepseekStoryboard.ts` & `h3VideoRules.ts`：当项目为 `live_action_vertical` 时：
    - 默认画幅 `544×960 (9:16)`、强制 `modeStrategy = "i2v"`（禁用 `ref2va` 防换脸）；
    - 分镜偏向近景/中近景/特写与正反打、强情绪钩子、3–6s 快切节奏，克制大远景与多人复杂手部互动。
  - 同步更新 `skills/storyloom/references/prompt-authoring.md`。
- [x] **P2.2 跨场成片拼接、音量归一化与 BGM 混音**
  - `apps/api/src/lib/stitch.ts`：
    - 支持按 `Episode` 跨全部 `Scene` 顺序拼接，尊重 `continueFromPrev` 0s 去重硬切与场间 `transitionOut`（硬切 / 短黑场）。
    - 新增单镜音频响度归一化（ffmpeg `loudnorm`），消除 H3 跨镜人声忽大忽小问题。
    - 支持按 `Scene` 挂载本地 BGM 音频（循环/淡入淡出），并通过 `sidechaincompress` 在人声出现时自动压低 BGM（ducking）。
- [x] **P2.3 9:16 竖屏字幕安全区预设**
  - `apps/api/src/lib/stitchSubtitles.ts`：新增竖屏短剧字幕预设（避开底部 22% 互动/标题区与右侧按钮区、大号高对比描边、单行控字数防折行遮脸）。
  - 预留独立后处理超分接口/脚本约定（如导出成片后接 Real-ESRGAN 2x 升 1080p），不阻塞常规拼接速度。

**P2 验收**：用真实 9:16 短剧样片（至少 2 场、20+ 镜）跑通「拆场 → 插件出图 → H3 渲染 → 审片重跑 → 跨场拼接（含 loudnorm + BGM ducking + 竖屏安全区字幕）」。
