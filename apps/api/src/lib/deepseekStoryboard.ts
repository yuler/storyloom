import {
  FrameAnchorRoleSchema,
  MAX_SHOT_REF_IMAGES,
  ProjectAssetKindSchema,
  StoryboardShotModeSchema,
  computeMinDialogueDurationSec,
  describeAspectRatio,
  formatH3SpokenDialogue,
  getFirstKeyframePrompt,
  normalizeShotKeyframePrompts,
  type ProductionPreset,
  type ProjectAssetKind,
  type StoryboardKeyframeStrategy,
  type StoryboardLongTakeStrategy,
  type StoryboardModeStrategy,
  type StoryboardShotMode,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { z } from "zod";
import { requestTextJson } from "./textModel";
import { newId } from "./ids";
import { H3_VIDEO_PROMPT_RULES } from "./h3VideoRules";
import {
  buildProjectAssetAuthoringRule,
  type ProposedProjectAsset,
} from "./projectAssets";

export interface StoryboardCharacterBrief {
  id: string;
  name: string;
  summary?: string;
  description: string;
  voiceProfile?: string;
  outfit?: string;
}

export interface StoryboardProjectAssetBrief {
  id: string;
  kind: ProjectAssetKind;
  name: string;
  description: string;
}

export interface GenerateStoryboardInput {
  story: string;
  projectDescription?: string;
  durationSec?: number | null;
  shotCount?: number | null;
  modeStrategy?: StoryboardModeStrategy;
  keyframeStrategy?: StoryboardKeyframeStrategy;
  longTakeStrategy?: StoryboardLongTakeStrategy;
  stylePrefix?: string;
  styleSuffix?: string;
  styleHint?: string;
  productionPreset?: ProductionPreset;
  characters: StoryboardCharacterBrief[];
  projectAssets?: StoryboardProjectAssetBrief[];
  aspectRatio?: { width?: number | null; height?: number | null };
}

export interface GenerateStoryboardWithAssetsResult {
  shots: StoryboardShotPlan[];
  newProjectAssets: ProposedProjectAsset[];
  /** Per-shot unresolved asset names (for newly proposed assets) aligned with `shots` index. */
  shotProposedAssetNames: string[][];
}

const RawKeyframeSchema = z.object({
  role: FrameAnchorRoleSchema,
  position: z.coerce.number().optional(),
  prompt: z.string().optional().default(""),
});

const RawProposedAssetSchema = z.object({
  kind: ProjectAssetKindSchema.optional().default("scene"),
  name: z.string().trim().min(1),
  description: z.string().optional().default(""),
  imagePrompt: z.string().optional().default(""),
});

const RawShotSchema = z.object({
  title: z.string().trim().min(1),
  durationSec: z.coerce.number().positive(),
  mode: StoryboardShotModeSchema.optional().default("i2v"),
  characterIds: z.array(z.string()).optional().default([]),
  characterNames: z.array(z.string()).optional().default([]),
  projectAssetIds: z.array(z.string()).optional().default([]),
  projectAssetNames: z.array(z.string()).optional().default([]),
  imagePrompt: z.string().optional().default(""),
  keyframes: z.array(RawKeyframeSchema).optional(),
  videoPrompt: z.string().trim().min(1),
  subtitle: z.string().optional().default(""),
  continueFromPrev: z.boolean().optional().default(false),
});

const DeepSeekStoryboardResponseSchema = z.object({
  newProjectAssets: z.array(RawProposedAssetSchema).optional().default([]),
  shots: z.array(RawShotSchema).min(1),
});

export async function generateEpisodeStoryboard(
  input: GenerateStoryboardInput,
  fetchImpl: typeof fetch = fetch
): Promise<StoryboardShotPlan[]> {
  const result = await generateEpisodeStoryboardWithAssets(input, fetchImpl);
  return result.shots;
}

export async function generateEpisodeStoryboardWithAssets(
  input: GenerateStoryboardInput,
  fetchImpl: typeof fetch = fetch
): Promise<GenerateStoryboardWithAssetsResult> {
  const isLiveActionVertical =
    input.productionPreset === "live_action_vertical";
  const modeStrategy: StoryboardModeStrategy = isLiveActionVertical
    ? "i2v"
    : (input.modeStrategy ?? "i2v");
  const keyframeStrategy: StoryboardKeyframeStrategy =
    input.keyframeStrategy ?? "balanced";
  const longTakeStrategy: StoryboardLongTakeStrategy =
    input.longTakeStrategy ?? "auto";
  const hasCharacters = input.characters.length > 0;
  const hasDuration = input.durationSec != null && input.durationSec > 0;
  const hasShotCount = input.shotCount != null && input.shotCount > 0;

  const targetCountText =
    hasShotCount && hasDuration
      ? `严格拆分为 ${input.shotCount} 个分镜镜头，所有镜头 durationSec 之和尽量贴近 ${input.durationSec} 秒（单镜 durationSec 需在 3~10 秒之间）。`
      : hasShotCount
        ? `严格拆分为 ${input.shotCount} 个分镜镜头，每镜 durationSec 需在 3~10 秒之间，请根据各镜剧情与节奏自行决定每镜时长。`
        : hasDuration
          ? `请根据目标总时长 ${input.durationSec} 秒自动规划合理的分镜数量（每镜 durationSec 需在 3~10 秒之间，总时长之和尽量贴近 ${input.durationSec} 秒）。`
          : "未指定分镜数量与目标总时长，请根据故事概要的剧情内容、叙事节奏与转折完整度，自主决定最合适的分镜数量与每镜时长（单镜 durationSec 需在 3~10 秒之间），不强行凑数或压缩剧情。";

  const modeStrategyRule =
    modeStrategy === "i2v"
      ? "生成模式策略：所有镜头统一设为 mode=\"i2v\"。"
      : modeStrategy === "ref2va"
        ? hasCharacters
          ? `生成模式策略：所有有角色出场（1~${MAX_SHOT_REF_IMAGES} 人）的镜头统一设为 mode="ref2va"；仅无角色空镜或超过 ${MAX_SHOT_REF_IMAGES} 人同框时设为 mode="i2v"。`
          : "生成模式策略：当前未提供出场角色，请全部设为 mode=\"i2v\"。"
        : hasCharacters
          ? `生成模式策略（自动混排）：请按镜头需要混排 mode="i2v" 与 mode="ref2va"：\n  - mode="i2v"（首帧图生视频）：所有带中文对白的镜头默认优先设为 mode="i2v"（用干净的首帧图锚定画幅，显著降低 H3 自行烧录底部字幕的概率）；同时也适合开场/转场、场景建立、多人复杂构图、需要精确道具/手机屏幕/空间布局的镜头，以及无角色空镜；\n  - mode="ref2va"（角色参考直接生视频，无需首帧图）：适合无对白的单人或双人中近景/特写、纯表情反应与肢体动作表演镜头（本镜出场角色必须为 1~${MAX_SHOT_REF_IMAGES} 人，不可为空镜）。`
          : "生成模式策略：当前未提供出场角色，所有镜头均设为 mode=\"i2v\"。";

  const keyframeStrategyRule =
    keyframeStrategy === "first_only"
      ? "   - 当 mode=\"i2v\" 时（关键帧策略：仅首帧）：每个 i2v 镜头只规划 1 张首帧（keyframes 仅包含 1 项 role=\"first\"），不要额外添加 middle 或 last。"
      : keyframeStrategy === "balanced"
        ? [
            "   - 当 mode=\"i2v\" 时（关键帧策略：精准克制多帧，默认推荐），支持为单镜规划 1~3 张关键帧（必有首帧 role=\"first\"，可选 1 张中间帧 role=\"middle\" 带 position 1~99，可选 1 张尾帧 role=\"last\"），目标让整集/本场约 25%~40% 的 i2v 镜头使用多帧，严格省图控时：",
            "     * 【单首帧红线（占 60%~75%）】：凡是纯对白正反打、微表情变化（冷笑/皱眉/眼神微动/轻微转头/眨眼/落泪）、静态立像、情绪反应、常规 3~5 秒短镜或画外音静帧微推，严禁加 middle/last 尾帧，一律仅配 1 张首帧让 H3 自然表演；",
            "     * 首帧 + 尾帧（2 帧）：仅限同一机位下发生「大幅肢体位移/姿态切换」（如蹲下捡物→起身、推门入画→落座）或「关键道具状态变化」（如掏出支票甩出、测谎钟亮红警报、翻开契约拍桌）的镜头；",
            "     * 首帧 + 中间帧 + 尾帧（3 帧）：仅限 ≥7 秒的核心高潮长镜且包含 2 个以上明显物理动作/道具状态转折节点的高光镜头（中间帧标明 position 如 40~60），切忌滥用 3 帧。",
          ].join("\n")
        : [
            "   - 当 mode=\"i2v\" 时（关键帧策略：丰富多帧，积极锚定画面演进），每个 i2v 镜头可规划 1~3 张关键帧（必有首帧 role=\"first\"，可选 1 张中间帧 role=\"middle\" 带 position 1~99，可选 1 张尾帧 role=\"last\"）。请积极利用多关键帧提升 MiniMax H3 视频的动作可控性与剧情张力，目标让整集约 60%~75% 的 i2v 镜头使用 2~3 张关键帧：",
            "     * 首帧 + 中间帧 + 尾帧（3 帧，高潮与长镜积极使用）：凡是 ≥6 秒且包含 2 个以上连续动作、情绪/剧情转折或高潮爆发节点的镜头（例如「起势动作 → 中段爆发/转折名场面 → 结果定格/反应」），应积极配齐 3 帧并标明中间帧 position（如 40~60）。当整集 i2v 镜头数 ≥6 镜时，请确保至少约 20%~30%（例如 10~15 镜中至少 2~4 镜）的高潮或长镜头配备 3 帧，严禁整集 0 个 3 帧镜头；",
            "     * 首帧 + 尾帧（2 帧，约占 40%~50%）：凡是在同一机位下有明显动作位移、表情/情绪反转、道具状态变化或需要精准收尾落点的镜头，默认配备首帧 + 尾帧；",
            "     * 仅首帧（1 帧，仅占约 25%~40%）：仅留给 3~4 秒短镜、纯静态氛围、单一轻微动作、画外音静帧或简单空镜。",
          ].join("\n");

  const longTakeStrategyRule =
    longTakeStrategy === "none"
      ? "   - 接力长镜头策略（none：不自动规划）：除非故事概要中显式要求某段落做一镜到底/接力长镜头，否则全部镜头设 continueFromPrev=false。"
      : longTakeStrategy === "more"
        ? "   - 接力长镜头策略（more：积极规划）：请积极在连续对话、追逐/互动戏与核心高潮段落规划多组 2~3 段连续的 7~10 秒接力长镜头（每组总长约 15~27 秒）。每组第 1 段设 continueFromPrev=false；第 2~3 段设 continueFromPrev=true（首帧由上段成片真实尾帧自动接力，无需单独出 first 图，imagePrompt/first 与上段末尾画面保持一致；默认不强配 middle/last 尾帧以节省出图，仅当该接力段本身包含大幅位移或关键道具状态变化时才配 1 张 last 落点帧；videoPrompt 紧接上段末尾动作与运镜无缝推进，不切机位）。若故事概要明确说明不需要长镜头则优先遵从故事概要。"
        : "   - 接力长镜头策略（auto：自动规划）：当整集/本场目标时长 ≥45 秒（或故事概要显式要求长镜头）时，自动在核心高潮、连续走位或连续对话段落规划 1~2 组 2~3 段连续的 6~10 秒接力长镜头（每组总长约 15~27 秒）：每组第 1 段设 continueFromPrev=false；第 2~3 段设 continueFromPrev=true（首帧由上段成片真实尾帧自动接力，无需单独出 first 图，imagePrompt/first 与上段末尾画面保持一致；默认不强配 middle/last 尾帧以节省出图，仅当该接力段本身包含大幅位移或关键道具状态变化时才配 1 张 last 落点帧；videoPrompt 紧接上段末尾动作与运镜无缝推进，不切机位）。常规换机位硬切一律设 continueFromPrev=false。若故事概要明确指定或禁止长镜头，优先遵从故事概要。";

  const ar = describeAspectRatio(
    input.aspectRatio?.width,
    input.aspectRatio?.height
  );
  const systemPrompt = [
    "你是一位资深的动画/影视分镜导演、喜剧编剧与 AI 音视频提示词专家（目标视频模型为 MiniMax H3，会同步生成画面与原生人声/音效）。",
    "用户会提供故事概要、可选的目标总时长（秒）与分镜数、出场角色设定与画风要求。",
    targetCountText,
    modeStrategyRule,
    "请为每个分镜输出 mode、imagePrompt、keyframes、videoPrompt 与 subtitle：",
    "1. 关键帧规划（imagePrompt 与 keyframes）：",
    keyframeStrategyRule,
    `   - 每张关键帧 prompt（给 Gemini 生成 ${ar.promptLabel}静态成片截帧）：按「电影/动画成片单帧截帧（满画幅无边框）」的镜头思维来写，严禁写成带纸边/花边/白底的插画说明。首帧必须写清：①景别与机位角度（如侧面微俯中景、过肩近景、低角度微仰等）与镜头景深/前中后景层次（如前景虚化遮挡物体、清晰主体、柔和虚化背景）；②完整饱满的场景环境与光线氛围；③各角色处于动作进行中的自然抓拍姿态、站位（如三分法构图，为后续视频运动与视线方向留出呼吸空间，避免正面呆板摆拍）与表情，并严格沿用角色设定中的发型、服装与配饰细节。不要写运镜过程、不要写声音/对白，不要在画面中出现任何文字、标签、箭头、色卡或水印。`,
    "   - 【同镜多帧红线（极其重要）】同一镜头内的首帧 / 中间帧 / 尾帧必须严格锁定同一机位轴线、透视关系与背景布局，只允许人物姿态、表情、道具状态与局部小位移/轻微推拉变化；严禁在同一镜头内换机位、反打、大幅换角度或大景别切换（如全景直切大特写）——需要换机位或大景别切换时，一律拆分为两个独立镜头！",
    "   - 中间帧 / 尾帧 prompt 写法：显式承接本镜首帧的同一机位轴线、透视、背景布局、光线氛围与角色发型服装，重点描写该时间节点变化后的角色姿态、表情、局部小位移与关键道具状态，保证与首帧构图完全对齐。",
    "   - imagePrompt 始终与首帧（role=\"first\"）的 prompt 保持一致；keyframes 数组按 first -> middle -> last 顺序输出本镜所有关键帧。",
    "   - 当 mode=\"ref2va\" 时：imagePrompt 留空字符串 \"\"，keyframes 填 []（该模式直接用角色参考图生成视频，无需关键帧图）。",
    "2. videoPrompt（给 MiniMax H3 同步生成画面与原生声音，极其重要）：",
    "   - 当 mode=\"i2v\" 时：紧接首帧画面，写运镜（推进/横摇/拉远等）、角色连续动作与表情变化，以及明确的声音设计（不要重复大段静态服装介绍）。若本镜规划了中间帧和/或尾帧，videoPrompt 必须紧扣「首帧起势 → 经过中间帧动作节点 → 自然落到尾帧定格」的连续过渡轨迹，避免写出与尾帧构图或落点矛盾的结局。",
    "   - 当 mode=\"ref2va\" 时：因没有首帧图，必须先交代清楚场景环境、时间（白天/夜晚/清晨等）、镜头景别与角色站位，再写运镜、连续动作、表情变化以及明确的声音设计（角色外貌会由参考图提供，无需冗长重复穿搭）。",
    "   - 【声音与台词硬性规范】每个分镜都必须有适当的声音：有人开口就写清原话，没人开口就写清现场音效和环境底噪。对白按镜头需要安排，不要整集都无对白，也不要每个分镜都强行开口。",
    "     * 严禁写「张嘴说话」「诉说着什么」「大喊」「聊了几句」（talks / chats）这类没有原话的虚指！",
    "     * MiniMax H3 会把引号里的文字当成画面上要画出来的字。对白一律放进 <d>[Chinese] ...</d>，严禁把对白放进任何引号；引号只允许用于画面里真实可见的招牌、标签文字。",
    "     * 台词长度必须宽松匹配该镜实际 durationSec（约 3~3.5 个汉字/秒，并预留 1~1.5 秒呼吸留白，严禁把 18~25 字长句塞进 4 秒短镜导致语速过赶或截断）。",
    "     * 知识讲解、情绪转折、人物互动优先给短对白；纯动作、过场、空镜、书写或操作过程可以无对白。",
    ...H3_VIDEO_PROMPT_RULES.map((line) => `     * ${line}`),
    "3. subtitle（用于成片外挂/烧录字幕）：",
    "   - 必须与本镜 videoPrompt 里 <d> 标签中的原话严格对应（无对白镜头填 \"\"；有对白时只写台词原文，不要加「角色名：」或「人名：」前缀）。字幕只写在 subtitle 字段，不要写进 videoPrompt。",
    "   - 若单镜较长（如 6~10 秒）且包含多句对白或明显停顿，请在 subtitle 中按行输出带镜内相对时间戳的多行格式，例如 \"[0.2-3.6] 第一句台词\\n[4.0-8.4] 第二句台词\"（起止秒数必须在 0~durationSec 范围内，便于后期精准合成 SRT 字幕）；短镜单句可直接写纯文本或单行时间戳。",
    "【单镜时长与接力长镜头规则】每个镜头的 durationSec 需在 3~10 秒之间，严禁超过 10 秒。如果输入的故事概要/脚本中已显式标注每镜时长（如「7s」「8s」「0:00–0:07」），优先严格保留脚本标注的单镜时长（超过 10 秒时拆为接力长镜）；自由规划时：",
    "   - 无台词镜头（纯反应、空镜、动作过场）：控制在 3~5 秒保持节奏干脆；",
    "   - 有台词镜头：至少 5 秒起步，按「汉字数÷3.5 + 1.2 秒呼吸余量」给足时长（6~10 秒很正常），避免镜头频繁跳跃、台词说不完；",
    ...(isLiveActionVertical
      ? [
          "【9:16 真人竖屏微短剧专项规范】",
          "   - 全部镜头强制使用 i2v（禁用 ref2va 防止真人换脸漂移）。",
          "   - 镜头语言优先中近景（medium close-up）、特写（close-up）与正反打（shot-reverse-shot），充分利用竖屏纵向构图突出人物微表情与情绪冲突，克制大远景与多人复杂手部接触动作（降低真人肢体畸变风险）。",
          "   - 节奏采用「强冲突快切 + 核心接力长镜」结合：常规对白正反打控制在 4~7 秒快切，每 2~3 镜制造一次情绪递进或信息反转；同时当本场/本集目标时长 ≥60 秒且 longTakeStrategy 非 none 时，必须包含 1~2 组 2~3 段连续的 6~9 秒接力长镜头（continueFromPrev=true，总长约 15~25 秒，用于连续入场走位、压迫逼近或高潮反转一镜到底推进），严禁整场 0 组接力长镜。",
          "   - 关键帧严控出图成本：纯对白与微表情变化一律只用 1 张首帧；仅大幅肢体位移或关键道具状态变化才加尾帧；接力后续段（continueFromPrev=true）默认不强配尾帧（仅当该段含大幅位移或道具状态切换时才配 1 张 last 落点）。",
          "   - 关键帧 imagePrompt 强调真实电影实景摄影质感、自然皮肤纹理、真实环境光影，绝不写网红磨皮、棚拍白底或动漫风格。",
        ]
      : []),
    longTakeStrategyRule,
    "同时请保持相邻镜头之间的叙事衔接、空间连贯与时间一致性。",
    "对于每个镜头，请用 characterIds 标注本镜出场的角色 ID（必须从用户提供的角色列表中选取；若无角色出场则填 []）。",
    "4. 项目级基础视觉素材（newProjectAssets 与每镜 projectAssetIds / projectAssetNames）：",
    "   - 分类：scene（核心场景/地点）、prop（核心道具/物件）、element（标志/特效/载具等特殊视觉元素）。",
    "   - 优先复用用户提供的「项目已有素材」：直接把已有素材 id 填入对应镜头的 projectAssetIds，严禁在 newProjectAssets 里重复建档。",
    `   - 克制新增：仅当本集出现跨镜头复用或对视觉一致性至关重要的新核心场景/道具/元素时，才放入 newProjectAssets（每集通常只新增 2~6 个；一次性普通背景或无关小物件不要建档），并${buildProjectAssetAuthoringRule(ar.promptLabel)}`,
    "   - 每个镜头用 projectAssetIds（已有素材 ID）和 projectAssetNames（对应已有或新增素材的名称）标注本镜用到的素材。",
    `严格只返回合法 JSON，结构为：{"newProjectAssets": [{"kind": "scene|prop|element", "name": "客厅", "description": "视觉设定", "imagePrompt": "${ar.label} 纯净空镜设定图描述"}], "shots": [{"title": "简短镜名", "durationSec": 6, "mode": "i2v", "continueFromPrev": false, "characterIds": ["chr_xxx"], "projectAssetIds": ["pas_xxx"], "projectAssetNames": ["客厅"], "imagePrompt": "首帧描述...", "keyframes": [{"role": "first", "prompt": "首帧描述..."}, {"role": "middle", "position": 50, "prompt": "可选中间帧描述..."}, {"role": "last", "prompt": "可选尾帧描述..."}], "videoPrompt": "...", "subtitle": "..."}]}（单帧镜头 keyframes 只放 1 项 first；ref2va 镜头 imagePrompt 为 "" 且 keyframes 为 []；无需新增素材时 newProjectAssets 填 []）。不要输出 markdown 代码块或任何多余解释。`,
  ].join("\n");

  const characterLines =
    input.characters.length > 0
      ? input.characters.map((c) => {
          const details = [
            c.summary?.trim() ? `简介：${c.summary.trim()}` : null,
            c.description.trim() ? `设定：${c.description.trim()}` : null,
            c.voiceProfile?.trim() ? `声线：${c.voiceProfile.trim()}` : null,
            c.outfit?.trim() ? `穿搭：${c.outfit.trim()}` : null,
          ]
            .filter(Boolean)
            .join("；");
          return `- id="${c.id}"，姓名="${c.name}"${details ? `（${details}）` : ""}`;
        })
      : ["（未指定出场角色，可按故事需要自由安排画面人物或空镜）"];

  const styleParts = [
    input.stylePrefix?.trim(),
    input.styleHint?.trim(),
    input.styleSuffix?.trim(),
  ].filter(Boolean);

  const existingAssets = input.projectAssets ?? [];
  const assetLines =
    existingAssets.length > 0
      ? existingAssets.map(
          (a) =>
            `- id="${a.id}"，类型="${a.kind}"，名称="${a.name}"${a.description.trim() ? `（${a.description.trim()}）` : ""}`
        )
      : ["（该项目素材库目前为空，请按克制原则在 newProjectAssets 中提取本集核心场景/道具/元素）"];

  const userLines = [
    input.projectDescription?.trim()
      ? `项目背景 / 世界观设定：\n${input.projectDescription.trim()}`
      : null,
    `故事概要：\n${input.story.trim()}`,
    hasDuration ? `目标总时长：${input.durationSec} 秒` : null,
    hasShotCount ? `指定分镜数：${input.shotCount} 镜` : null,
    styleParts.length > 0 ? `画风与风格要求：${styleParts.join("；")}` : null,
    `可选出场角色：\n${characterLines.join("\n")}`,
    `项目已有基础素材（优先复用）：\n${assetLines.join("\n")}`,
  ].filter(Boolean);

  const parsedJson = await requestTextJson({
    systemPrompt,
    userPrompt: userLines.join("\n\n"),
    action: "storyboard_generate",
    fetchImpl,
  });

  const validated = DeepSeekStoryboardResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("AI 返回的分镜字段不完整，请重试");
  }

  const validIds = new Set(input.characters.map((c) => c.id));
  const idByName = new Map(input.characters.map((c) => [c.name.trim(), c.id]));
  const validAssetIds = new Set(existingAssets.map((a) => a.id));
  const assetIdByName = new Map(
    existingAssets.map((a) => [a.name.trim().toLowerCase(), a.id])
  );

  const newProjectAssets: ProposedProjectAsset[] = [];
  const seenNewNames = new Set<string>();
  for (const item of validated.data.newProjectAssets) {
    const cleanName = item.name.trim();
    const key = cleanName.toLowerCase();
    if (!cleanName || assetIdByName.has(key) || seenNewNames.has(key)) continue;
    seenNewNames.add(key);
    newProjectAssets.push({
      kind: item.kind,
      name: cleanName,
      description: item.description.trim(),
      imagePrompt: item.imagePrompt.trim(),
    });
  }

  const shotProposedAssetNames: string[][] = [];

  const shots = validated.data.shots.map((shot, idx) => {
    const matchedIds = new Set<string>();
    for (const rawId of shot.characterIds) {
      if (validIds.has(rawId)) {
        matchedIds.add(rawId);
      } else {
        const byName = idByName.get(rawId.trim());
        if (byName) matchedIds.add(byName);
      }
    }
    for (const rawName of shot.characterNames) {
      const byName = idByName.get(rawName.trim());
      if (byName) matchedIds.add(byName);
    }

    const matchedAssetIds = new Set<string>();
    const proposedNames = new Set<string>();
    for (const rawId of shot.projectAssetIds) {
      const trimmed = rawId.trim();
      if (validAssetIds.has(trimmed)) {
        matchedAssetIds.add(trimmed);
      } else {
        const key = trimmed.toLowerCase();
        const existingId = assetIdByName.get(key);
        if (existingId) matchedAssetIds.add(existingId);
        else if (seenNewNames.has(key)) proposedNames.add(trimmed);
      }
    }
    for (const rawName of shot.projectAssetNames) {
      const trimmed = rawName.trim();
      const key = trimmed.toLowerCase();
      const existingId = assetIdByName.get(key);
      if (existingId) matchedAssetIds.add(existingId);
      else if (seenNewNames.has(key)) proposedNames.add(trimmed);
    }
    shotProposedAssetNames.push(Array.from(proposedNames));

    const characterIds = Array.from(matchedIds);
    const canRef2va =
      characterIds.length >= 1 && characterIds.length <= MAX_SHOT_REF_IMAGES;
    let resolvedMode: StoryboardShotMode = shot.mode;
    if (modeStrategy === "i2v" || !canRef2va) {
      resolvedMode = "i2v";
    } else if (modeStrategy === "ref2va") {
      resolvedMode = "ref2va";
    }

    const rawKeyframes =
      keyframeStrategy === "first_only"
        ? shot.keyframes?.filter((k) => k.role === "first")
        : shot.keyframes;
    const normalizedKeyframes = normalizeShotKeyframePrompts({
      imagePrompt: shot.imagePrompt,
      keyframePrompts: rawKeyframes,
      mode: resolvedMode,
    });
    const firstPrompt = getFirstKeyframePrompt(normalizedKeyframes, "");

    const formattedVideoPrompt = formatH3SpokenDialogue(shot.videoPrompt);
    const trimmedSubtitle = shot.subtitle.trim();
    const minDialogueDur = computeMinDialogueDurationSec(
      trimmedSubtitle,
      formattedVideoPrompt
    );
    const safeDurationSec = Math.min(
      10,
      Math.max(3, Math.max(Math.round(shot.durationSec * 10) / 10, minDialogueDur))
    );

    return {
      id: newId("sb"),
      order: idx + 1,
      title: shot.title,
      durationSec: safeDurationSec,
      mode: resolvedMode,
      continueFromPrev: idx > 0 ? Boolean(shot.continueFromPrev) : false,
      characterIds,
      projectAssetIds: Array.from(matchedAssetIds),
      characterOutfitOverrides: {},
      imagePrompt: resolvedMode === "ref2va" ? "" : firstPrompt,
      keyframes: normalizedKeyframes.map((kf) => ({
        ...kf,
        assetId: null,
        assetUrl: null,
        edgeId: null,
      })),
      videoPrompt: formattedVideoPrompt,
      subtitle: trimmedSubtitle,
      imageAssetId: null,
      imageAssetUrl: null,
      syncedShotId: null,
    };
  });

  return { shots, newProjectAssets, shotProposedAssetNames };
}
