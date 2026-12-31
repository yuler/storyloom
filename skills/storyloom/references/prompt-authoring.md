# Storyloom 分镜与提示词创作规范

> **代码真相源（修改以下文件时须同步更新本规范）：**
> - `packages/shared/src/h3Sanitize.ts`（编译层无损清洗与音效拆槽）
> - `packages/shared/src/resolve.ts`（MiniMax H3 官方三段式编译与声线注入）
> - `apps/api/src/lib/deepseekStoryboard.ts`（AI 分镜生成规范）
> - `apps/api/src/lib/shotRefine.ts`（单镜精修规范）
> - `apps/api/src/lib/h3VideoRules.ts`（分镜生成与单镜精修共用的 H3 `videoPrompt` 规则）

凡是通过 CLI 直接起草、改写或微调分镜与镜头（`episode storyboard set`、`shot create`、`shot update`），涉及 `imagePrompt`、`videoPrompt`、`keyframes`、`subtitle`、`durationSec`、`continueFromPrev` 时，必须严格遵守本规范。

---

## 1. 镜头时长、节奏与接力长镜头

- **单镜时长硬范围**：每镜必须为 **3–10 秒**（绝不超过 10s；H3 Turbo LoRA 步数保持默认：`i2v`/`t2v` 为 `8`，`ref2va` 为 `4`）。
- **按节奏拉开时长并保护台词**：
  - **3–5s**：无对白反应镜、视觉包袱、空镜、转场、单一小动作。
  - **5–10s（含对白下限）**：凡含口语台词的镜头必须 **≥ 5s**（`≥ 124 frames`），下限按 `ceil(台词字数 / 3.5 + 1.2s 气口)` 计算（封顶 `10s / 243 frames`），对齐到 H3 `17k + 5` 帧网格。
- **接力长镜头（`longTakeStrategy` / `continueFromPrev`）**：
  - `longTakeStrategy` 默认 `"auto"`（≥ 45s 集数自动在核心高潮或连续对话处规划 1–2 组 2–3 段 8–10s 接力长镜）；可选 `"none"`（不自动规划）或 `"more"`（积极规划多组）。若剧本已显式标注长镜头或逐镜时长，优先遵从剧本（单镜 >10s 时拆为接力段）。
  - **接力段结构**：第 1 段 `continueFromPrev: false`；第 2–3 段 `continueFromPrev: true`（首帧沿用前段成片尾帧，无需单独出 `first` 图，默认不强配 `middle`/`last` 尾帧以省图，仅当该段含大幅位移或关键道具状态变化时才配 1 张 `last` 落点帧）。
  - **出图与渲染交接**：Gemini 阶段接力段跳过独立 `first` 首帧（沿用前段 `last` 帧作锚点）；渲染队列会自动串行等待前镜完成 → 提取前镜成片真实尾帧写回画布并注入 → 前镜失败则自动阻断，不拿旧图硬跑。拼接时 `continueFromPrev` 边界强制 0s 硬切并去重 1 帧。

---

## 2. 模式策略（`mode`：`i2v` vs `ref2va`）

- **`i2v`（对白镜与复杂镜默认）**：凡含中文口语台词（首帧锚定构图可显著压制 H3 自动烧字幕）、开场/转场、建立场景、多人复杂调度、精确道具/屏幕、空镜，一律用 `i2v`。
- **`ref2va`（`imagePrompt: ""`，`keyframes: []`）**：仅用于 **无对白** 的 1–2 人中近景反应镜或纯肢体表演镜；严禁用于空镜或对白镜。
- **9:16 真人竖屏短剧模式（`productionPreset: "live_action_vertical"`）**：
  - 全集强制锁定 `i2v`（禁用 `ref2va` 防真人换脸漂移），默认画幅 `544×960`（9:16），关键帧策略默认 **`balanced`**（25%–40% 精准多帧）：纯对白、微表情变化（冷笑/皱眉/轻微转头）一律仅单首帧，仅大幅肢体位移或关键道具状态变化才加尾帧。
  - 镜头语言采用「强冲突快切 + 核心接力长镜」结合：常规中近景/特写正反打控制 4–7s 快切，同时单场 ≥60s 且 `longTakeStrategy` 非 `none` 时，每场必含 **1–2 组 2–3 段 6–9s 接力长镜（`continueFromPrev: true`，共 15–25s）**，克制大远景与多人复杂手部接触动作。
  - 关键帧提示词强调电影实景摄影质感、真实自然皮肤纹理与环境光影，反棚拍感、反塑料感、反网红磨皮滤镜。

---

## 3. Gemini 关键帧策略与两阶段锁图

- **默认策略收敛为精准 `balanced`**：`keyframeStrategy` 默认 `"balanced"`（约 25%–40% 的 `i2v` 镜头用多帧）。**红线**：纯对白、微表情变化、静态立像一律只给 1 张首帧；仅同镜发生大幅肢体位移/姿态切换或关键道具状态变化时才加 `last`（或 `middle+last`）。
- **同镜多帧硬红线（锁机位、锁透视、锁背景）**：
  - 同一镜头的 `first` / `middle` / `last` **必须严格锁定同一机位轴线、景别透视与背景布局**，只允许人物姿态、表情、道具状态与局部小位移/轻微推拉。
  - 凡需要大幅换机位、正反打或大景别切换，**一律拆分为两个独立镜头**，绝不在同镜多帧里硬切机位。
- **两阶段锁图认知**：
  - 阶段 1 仅生成全部独立 `first` 帧（`continueFromPrev: true` 的接力段跳过独立首帧）。
  - 阶段 2 生成 `middle` / `last` 帧时，以同镜 `first` 帧作为主底图 + 角色定妆照（不带 `scene` 场景设定图重绘布局），因此 `middle` / `last` 提示词必须显式声明继承首帧的场景、机位、光影与人物外观，只写该节点的动作/表情/道具变化。
- **静态帧书写规则**：
  - 满画幅、无黑边电影/动画静帧（匹配项目画幅），`imagePrompt` 必须与 `first` 帧完全一致，`keyframes` 按 `first` → `middle` → `last` 排序。
  - 首帧写清：① 景别、机位角度与前中后景层次；② 完整环境与光影氛围；③ 人物动态定格姿势、构图留白与角色设定一致的发型/服装/配饰。
  - 严禁在关键帧提示词里出现运镜、声音/台词、屏幕文字、标注、箭头、色卡或水印。

---

## 4. MiniMax H3 `videoPrompt` 防串词与音效拆槽（核心）

沿用 H3 原生架构，**不自造 `<action>` / `<emotion>` 等非原生标签**。规则来源：MiniMax 官方提示词写法（描述用英文，`<d>` 内只放语言标签与原话）、Comfy H3 提示词指南（cfg 1 无负向分支）、vllm-omni#8905（中文描述被读进人声轨，改英文描述后消失）。共享规则代码见 `apps/api/src/lib/h3VideoRules.ts`。

### 4.1 语言分区（防串词核心）

- **`<d>` 外一律英文**：镜头运动、动作、表情、说话语气、音效全部用简洁英文书写。H3 会把 `<d>` 外的中文描述（如「小林双眼放大」）误读成台词。
- **`<d>` 内只放中文原话**：`<d>[Chinese] 原话</d>`，不放语气、动作或说明。
- **角色名保留中文**：紧跟稳定编号，如 `小林 (S1)`，供 `resolve.ts` 绑定声线；除角色名外不出现中文。
- 历史中文 `videoPrompt` 仍可编译（中文清洗与 `音效：` 拆槽继续兼容），新写或重写一律用英文描述。
- 项目画风前缀/后缀（`stylePrefix` / `styleSuffix`）只用于 Gemini 关键帧与 `t2v`；`i2v` / `ref2va` 编译时不拼进 H3 提示词（画风已由首帧或参考图决定）。
- 角色 `voiceProfile` 用英文写年龄、音高、音色、语速与说话习惯，编译时以 `Speaker voice profiles: (S1) 小林: ...` 注入 `overall_soundscape`。

### 4.2 固定分区语序

1. **视觉白描（英文）**：镜头运动、可见的肢体幅度/速度、表情与道具物理变化（`i2v` 承接首帧平滑过渡到中/尾帧；`ref2va` 先交代场景、时间段、景别与站位）。
2. **对白段（如有）**：`小林 (S1) <英文当镜语气>: <d>[Chinese] 台词内容</d>`。多轮对白按「动作 + 台词」交替，但两句台词之间的动作尽量短，能挪到第一句台词之前的就挪到前面。
3. **尾句音效拆槽**：最后一句统一以 `SFX:` 开头，写英文客观物理声源与环境底噪。

### 4.3 只用正向描述

- H3 以 cfg 1 运行、没有负向分支：`no X`、`without X`、`don't`、`silent`、`无对白`、`不要字幕` 都会把 X 加进去。
- 安静环境写具体底噪：`SFX: faint computer fan hum and distant keyboard taps.`
- 编译层的 `overall_soundscape` 基础句同样是正向写法（`H3_DEFAULT_SOUNDSCAPE` / `H3_SILENT_SOUNDSCAPE`，见 `resolve.ts`）。

### 4.4 音效拆槽约定（`SFX:`）

- 每镜末尾写：`SFX: <objective physical sources and ambience>`。
- 编译时 `h3Sanitize.ts` 将 `SFX:`（及历史写法 `音效：` / `环境音：`）从 `integrated_multimodal_description:` 抽离，`resolve.ts` 以 `Ambient & foley: ...` 合入 `overall_soundscape:`。
- 不要用 `伴随…声` 一类隐式句式，确保 100% 命中拆槽。

### 4.5 画外音模板

画外音镜头默认 **单首帧 + 轻微推镜**：

- **画面有人物**：`The person on screen stays still with lips closed throughout. Voiceover (S1): <d>[Chinese] ...</d> SFX: ...`（人物做无口型小动作时也必须保留 lips closed 句）。
- **画面无人物（空镜 / 道具特写）**：省去闭嘴句，直接写客观画面 + `Voiceover (S1): <d>[Chinese] ...</d> SFX: ...`。

### 4.6 禁用写法与替代

> 后端 `h3Sanitize.ts` 仍会对 `<d>` 外的中文声线词与中文拟声词做无损清洗，仅为历史数据兜底。Agent 严禁依赖它。

| 禁止类别       | 雷区示例（严禁写入 `videoPrompt`）                                      | 正确写法                                                                    |
| -------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **中文描述**   | `小林双眼放大`、`镜头缓推`（写在 `<d>` 外）                             | `小林 (S1)'s eyes widen.`、`Slow push-in.`                                  |
| **比喻修辞**   | `like a deflated balloon`、`as if`、`像…一样`                           | 写可见幅度与速度：`shoulders sag and he slumps back into the chair`         |
| **拟声词**     | `bang`、`crash`、`whoosh`、`click`、`咔嚓`、`哐当`                      | 视觉写物理运动，声音放尾句 `SFX: office chair casters rolling fast`         |
| **内联声线词** | `bright high-pitched young male voice`、`fast pace`、`偏清亮高亢的男声` | 不写；`resolveShot` 自动注入 `Speaker voice profiles:`，只写当镜语气        |
| **抽象内心词** | `in despair`、`heartbroken`、`心如死灰`                                 | 写可见表情：`eyes go blank, mouth corners turn down`                        |
| **光色温度词** | `cold blue light`、`warm yellow light`、`natural light`                 | 只写时间段（`daytime` / `night` / `early morning`）；光影留在 `imagePrompt` |
| **否定指令**   | `no dialogue`、`no music`、`no subtitles`、`silent`、`无对白`           | 直接省略；用具体 `SFX: ...` 表达安静环境                                    |
| **旁白触发词** | `narration`、`commentary`（非画外音镜）                                 | 直接省略                                                                    |

### 4.7 对白与无对白红线

- **对白格式**：台词必须包裹在 `<d>[Chinese] ...</d>` 中，**严禁使用引号**（`“”`、`「」`、`""` 会被 H3 画成画面字幕；引号仅用于真实可见标牌）。严禁写 `talks`、`chats`、`张嘴说话` 等没有原话的占位语。
- **台词长度**：按 **~3–3.5 字/秒 + 1.2s 气口** 匹配 `durationSec`。
- **无对白镜头**：纯英文视觉白描 + 尾句 `SFX: ...`。
- **规避画面浮字**：屏幕/手机特写旁避免堆砌抽象形容词，通知写具体动作（`The phone vibrates repeatedly on the desk`）。

### 4.8 正反例对照

- **对白镜**
  - ❌ Bad：`小林像弹簧一样弹起，转椅被撞得哗啦滑开，偏清亮高亢的青年男声大喊：“把你网线拔了！” 伴随脚步扑腾声。`
  - ✅ Good：`Wide shot. 小林 (S1) kicks off the floor and springs to his feet; the office chair behind him rolls back fast. 小林 (S1) shouts in frustration: <d>[Chinese] 把你网线拔了！</d> SFX: office chair casters rolling fast, hurried footsteps, low air-conditioner hum.`
- **画外音镜（有人物）**
  - ❌ Bad：`镜头缓推，林晓眼神充满生无可恋，冷淡平直的青年女声旁白响起：<d>[Chinese] 又加班到十一点。</d> 室内安静无背景音。`
  - ✅ Good：`Close-up, slow push-in. 林晓 sits at her desk staring blankly. The person on screen stays still with lips closed throughout. Voiceover (S1): <d>[Chinese] 又加班到十一点。</d> SFX: quiet office, faint computer fan hum and distant keyboard taps.`
- **无对白镜**
  - ❌ Bad：`冷蓝屏幕光下，茶杯哐当倒在桌上，水哗啦流开，无对白。`
  - ✅ Good：`Close-up, static camera, night. An elbow knocks a ceramic mug over on the desk; the mug rolls half a turn and tea spreads across the surface. SFX: dull thud of ceramic on wood, liquid spilling across the desk.`

---

## 5. 字幕（`subtitle`）与项目素材（`projectAssetIds`）

- `subtitle` 必须与 `<d>` 内台词逐字一致（无对白镜头为 `""`；严禁加 `角色名：` 前缀）。
- 6–10s 镜头含多句台词或明显停顿时，使用镜头内相对时间戳：`[0.2-3.6] 第一句\n[4.0-8.4] 第二句`（范围在 `0~durationSec`）。
- 优先复用已有项目素材（`scene` / `prop` / `element`）的 `projectAssetIds`，仅在高频复现或关键视觉道具时新建素材。

---

## 6. 提交前 6 项自检清单

在调用 `episode storyboard set`、`shot create` 或 `shot update` 前，逐镜默默过一遍以下 6 项，全部通过再提交：

1. **语言分区**：`videoPrompt` 中 `<d>` 外全是英文（除角色中文名），无比喻、拟声词、内联声线词、光色词。
2. **只用正向描述**：没有 `no` / `without` / `silent` / `无对白` 等否定或禁令句。
3. **台词与字幕**：台词全部包裹在 `<d>[Chinese] ...</d>` 且无引号，与 `subtitle` 逐字一致，含台词镜头 `durationSec ≥ 5`；尾句为显式 `SFX: ...`。
4. **画外音合规**：有人物入画的画外音已写 `The person on screen stays still with lips closed throughout.` + `Voiceover (S1): <d>[Chinese] ...</d>`（默认单首帧微推）；空镜/道具特写省去闭嘴句。
5. **关键帧锁机位与克制省图**：默认精准 `balanced`（25%–40% 多帧）；纯对白/微表情变化一律单首帧；同镜 `first`/`middle`/`last` 严格锁定同一机位轴线、透视与背景布局（换机位已拆成独立镜头）。
6. **接力长镜头**：单镜 ≤ 10s；`live_action_vertical` ≥60s 场次必含 1–2 组接力长镜；`continueFromPrev: true` 的接力段跳过独立首帧且默认不强配尾帧（仅大幅位移或道具状态变化时配 `last`）。
