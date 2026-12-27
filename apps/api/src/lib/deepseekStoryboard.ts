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
import type { ProposedProjectAsset } from "./projectAssets";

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
  durationSec?: number | null;
  shotCount?: number | null;
  modeStrategy?: StoryboardModeStrategy;
  keyframeStrategy?: StoryboardKeyframeStrategy;
  longTakeStrategy?: StoryboardLongTakeStrategy;
  stylePrefix?: string;
  styleSuffix?: string;
  styleHint?: string;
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
  const modeStrategy: StoryboardModeStrategy = input.modeStrategy ?? "i2v";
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
            "   - 当 mode=\"i2v\" 时（关键帧策略：适度多帧，默认推荐），支持为单镜规划 1~3 张关键帧（必有首帧 role=\"first\"，可选 1 张中间帧 role=\"middle\" 带 position 1~99，可选 1 张尾帧 role=\"last\"），目标让整集约 30%~45% 的 i2v 镜头使用多帧：",
            "     * 仅首帧（1 帧，占 55%~70%）：适用于 3~5 秒常规镜头、单一连续动作、轻微表情变化或画外音静帧微推；",
            "     * 首帧 + 尾帧（2 帧）：适用于同一机位下人物姿态、表情、动作幅度或道具状态有明显起止反差、需要精准落点的镜头；",
            "     * 首帧 + 中间帧 + 尾帧（3 帧）：仅限 ≥7 秒的核心高潮长镜或包含 2 个以上关键动作转折节点的高光镜头（中间帧标明 position 如 40~60），切忌滥用 3 帧。",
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
        ? "   - 接力长镜头策略（more：积极规划）：请积极在连续对话、追逐/互动戏与核心高潮段落规划多组 2~3 段连续的 7~10 秒接力长镜头（每组总长约 15~27 秒）。每组第 1 段设 continueFromPrev=false（可按需配 last 尾帧）；第 2~3 段设 continueFromPrev=true（首帧直接沿用上段真实尾帧，imagePrompt/first 与上段末尾画面一致，videoPrompt 紧接上段末尾动作与运镜无缝推进，不切机位）。若故事概要明确说明不需要长镜头则优先遵从故事概要。"
        : "   - 接力长镜头策略（auto：自动规划）：当整集目标时长 ≥45 秒（或故事概要显式要求长镜头）时，自动在核心高潮或连续对话段落规划 1~2 组 2~3 段连续的 7~10 秒接力长镜头（每组总长约 15~27 秒）：每组第 1 段设 continueFromPrev=false；第 2~3 段设 continueFromPrev=true（首帧直接复用上段成片真实尾帧，imagePrompt/first 与上段末尾画面保持一致，videoPrompt 紧接上段末尾动作与运镜无缝推进，不切机位）。常规切镜一律设 continueFromPrev=false。若故事概要明确指定或禁止长镜头，优先遵从故事概要。";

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
    "   - videoPrompt 不要写色温、灯光颜色或光线色调。严禁出现「冷蓝环境光」「冷蓝光线」「冷蓝色环境光」「屏幕冷光」「冷光」「暖黄灯光」「自然光」「晨光」这类布光词。时间用白天/夜晚/清晨交代即可；光线氛围只写在 imagePrompt。",
    "   - 【声音与台词硬性规范】每个分镜都必须有适当的声音：有人开口就写清原话，没人开口就写清现场音效和环境底噪。对白按镜头需要安排，不要整集都无对白，也不要每个分镜都强行开口。",
    "     * 严禁写「张嘴说话」「诉说着什么」「大喊」「聊了几句」这类没有原话的虚指！",
    "     * MiniMax H3 会把引号里的文字当成画面上要画出来的字。对白一旦写成 “……” 「……」 \"……\"，就容易把台词画进画面。声音要保留，成片字幕后期再叠。",
    "     * 【防串音与白描化硬性规范（极其重要）】MiniMax H3 会把描述中的中文修辞和拟声词字面化为多余背景音，甚至直接读进人声轨。写 videoPrompt 时必须遵守：",
    "       1) 纯中文极简白描：严禁使用比喻/明喻修辞（如「像泄了气的皮球」「像弹簧一样」「仿佛」「宛如」）、严禁使用中文拟声词/象声词（如「哗啦」「砰」「啪」「咔嚓」「哐当」「咔哒」「叮」「哔」「扑腾」「咕噜」「吱呀」「嗡嗡」「滋啦」）、严禁写抽象内心状态词（如「充满生无可恋」「心如死灰」）。全部改写为可拍摄的肢体幅度、运动速度、面部微表情与客观声源名词（如「双肩垮下滑靠椅背」「双脚猛蹬瞬间弹起」「转椅滚轮摩擦声」「急促脚步声」）。",
    "       2) 分区短句结构与尾句音效槽：推行「① 纯视觉客观动作与运镜 → ② 说话人 (S1) + 简短即时语气：<d>[Chinese] 原话</d> → ③ 尾句以『音效：』开头的客观物理音效」（单镜多轮对白可按动作与对白交替，物理音效统一以 `音效：...` 收尾，便于系统自动抽离进 H3 音轨槽位），避免把声音词和动作词混缠在长句里。",
    "       3) 禁止正文抄写固定声线设定：有对白时只写说话人姓名、稳定编号 (S1)/(S2) 与本镜即时语气/情绪（如「有气无力地问」「压低声音说」「情绪崩溃地大喊」），不要在 videoPrompt 正文中重复抄写角色的固定声线设定（如「偏清亮高亢的青年男声、语速偏快」——系统会自动把角色声线设定注入音轨参数，正文中堆砌长段声线描述极易诱发旁白串词）。原话必须放进 <d>[Chinese] ...</d>，说话人、动作、语气写在标签外面。示例：原野 (S1) 从困惑转为惊讶，大声问：<d>[Chinese] 啥？不是早就确定小棉袄了吗，咋突然变卦了？</d> 音效：室内安静，远处轻微脚步声。",
    "       4) 画外音/内心独白固化模板：若本镜为画外音或内心独白（画面人物未开口说话），默认仅用单首帧微推镜头，且 videoPrompt 必须使用固定闭嘴模板：「画面人物保持静止、嘴唇全程紧闭，不张口。画外音 (S1)：<d>[Chinese] 原话</d> 音效：...」，防止模型误把画外音配成画面人物张嘴。",
    "       5) 正反改写范例：",
    "          - Bad：小林瘫在椅子上像泄了气的皮球，偏清亮高亢的青年男声充满生无可恋，小林 (S1) 问：<d>[Chinese] 下周这些活到底谁干？</d>",
    "          - Good：中景镜头微推，小林双肩垮下，整个人软塌塌滑靠在椅背上，眼神发直，缓慢转头指向阿智。小林 (S1) 有气无力地问：<d>[Chinese] 下周这些活到底谁干？</d> 音效：室内安静，办公椅受压轻响。",
    "          - Bad：小林像弹簧一样弹起扑向插座，转椅被撞得哗啦滑开，小林 (S1) 炸毛大喊：<d>[Chinese] 把你网线拔了！</d> 伴随脚步扑腾声。",
    "          - Good：全景镜头中，小林双脚猛蹬地面瞬间弹身站起，大步冲向插座，身后转椅被撞得向后急速滑出。小林 (S1) 情绪崩溃地大喊：<d>[Chinese] 把你网线拔了！</d> 音效：转椅滚轮快速滑动摩擦声与急促脚步声。",
    "     * 严禁把对白放进任何引号。引号只允许用于画面里真实可见的招牌、标签文字。台词长度必须宽松匹配该镜实际 durationSec（约 3~3.5 个汉字/秒，并预留 1~1.5 秒呼吸留白，严禁把 18~25 字长句塞进 4 秒短镜导致语速过赶或截断），并补充具体现场音效（如玻璃杯碰撞、手机提示音、椅子挪动、笑声等）。",
    "     * 知识讲解、情绪转折、人物互动优先给短对白；纯动作、过场、空镜、书写或操作过程可以无对白。",
    "     * 无对白的镜头：严禁出现任何说话、旁白或口播词，直接用纯视觉动词描写画面动作，并另起一句只写客观环境底噪与细微物理音效（如「室内安静，只有窗外细雨声与挂钟滴答声。」），不要写「无对白」「无背景音」等否定指令，也不要把挠头/抓耳等肢体动作写成口语拟声词，防止模型把动作指令读成人声。",
    "     * 描写通知或声音时用具象画面动作与纯听觉描述（如「手机在桌面连续震动并发出提示音」），避免在手机/屏幕描写旁堆砌「此起彼伏」「红光闪烁」等四字成语，防止模型把抽象词画成漂浮气泡文字；非对白镜头也避免使用「讲解」「解说」「口播」「旁白」等强字幕触发词。",
    "     * videoPrompt 只写看得见、听得见的内容。不要写字幕、caption、水印，也不要写「不要字幕」这类禁令。",
    "3. subtitle（用于成片外挂/烧录字幕）：",
    "   - 必须与本镜 videoPrompt 里 <d> 标签中的原话严格对应（无对白镜头填 \"\"；有对白时只写台词原文，不要加「角色名：」或「人名：」前缀）。字幕只写在 subtitle 字段，不要写进 videoPrompt。",
    "   - 若单镜较长（如 6~10 秒）且包含多句对白或明显停顿，请在 subtitle 中按行输出带镜内相对时间戳的多行格式，例如 \"[0.2-3.6] 第一句台词\\n[4.0-8.4] 第二句台词\"（起止秒数必须在 0~durationSec 范围内，便于后期精准合成 SRT 字幕）；短镜单句可直接写纯文本或单行时间戳。",
    "【单镜时长与接力长镜头规则】每个镜头的 durationSec 需在 3~10 秒之间，严禁超过 10 秒。如果输入的故事概要/脚本中已显式标注每镜时长（如「7s」「8s」「0:00–0:07」），优先严格保留脚本标注的单镜时长（超过 10 秒时拆为接力长镜）；自由规划时：",
    "   - 无台词镜头（纯反应、空镜、动作过场）：控制在 3~5 秒保持节奏干脆；",
    "   - 有台词镜头：至少 5 秒起步，按「汉字数÷3.5 + 1.2 秒呼吸余量」给足时长（6~10 秒很正常），避免镜头频繁跳跃、台词说不完；",
    longTakeStrategyRule,
    "同时请保持相邻镜头之间的叙事衔接、空间连贯与时间一致性。",
    "对于每个镜头，请用 characterIds 标注本镜出场的角色 ID（必须从用户提供的角色列表中选取；若无角色出场则填 []）。",
    "4. 项目级基础视觉素材（newProjectAssets 与每镜 projectAssetIds / projectAssetNames）：",
    "   - 分类：scene（核心场景/地点）、prop（核心道具/物件）、element（标志/特效/载具等特殊视觉元素）。",
    "   - 优先复用用户提供的「项目已有素材」：直接把已有素材 id 填入对应镜头的 projectAssetIds，严禁在 newProjectAssets 里重复建档。",
    `   - 克制新增：仅当本集出现跨镜头复用或对视觉一致性至关重要的新核心场景/道具/元素时，才放入 newProjectAssets（每集通常只新增 2~6 个；一次性普通背景或无关小物件不要建档），并为每个新增素材写清 description（视觉设定）和给 Gemini 用的 ${ar.promptLabel}纯净参考图 imagePrompt（无人物无文字无水印）。`,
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
