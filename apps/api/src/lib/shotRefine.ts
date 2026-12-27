import {
  FrameAnchorRoleSchema,
  describeAspectRatio,
  formatFrameAnchorLabel,
  formatH3SpokenDialogue,
  getFirstKeyframePrompt,
  normalizeShotKeyframePrompts,
  type ShotKeyframePrompt,
  type ShotRefineResult,
  type ShotRefineTarget,
  type StoryboardKeyframeStrategy,
} from "@storyloom/shared";
import { z } from "zod";
import type { StoryboardCharacterBrief } from "./deepseekStoryboard";
import { requestTextJson } from "./textModel";

export interface RefineShotInput {
  target: ShotRefineTarget;
  instruction?: string;
  keyframeStrategy?: StoryboardKeyframeStrategy;
  title: string;
  durationSec: number;
  mode: "i2v" | "ref2va" | "t2v";
  imagePrompt: string;
  keyframePrompts?: ShotKeyframePrompt[];
  videoPrompt: string;
  subtitle: string;
  story?: string;
  styleHint?: string;
  characters?: StoryboardCharacterBrief[];
  aspectRatio?: { width?: number | null; height?: number | null };
}

const RawKeyframeSchema = z.object({
  role: FrameAnchorRoleSchema,
  position: z.coerce.number().optional(),
  prompt: z.string().optional().default(""),
});

const RefineResponseSchema = z.object({
  imagePrompt: z.string().optional(),
  keyframePrompts: z.array(RawKeyframeSchema).optional(),
  videoPrompt: z.string().optional(),
  subtitle: z.string().optional(),
});

function buildGeminiImageRules(
  keyframeStrategy: StoryboardKeyframeStrategy,
  aspectRatio?: { width?: number | null; height?: number | null }
): string {
  const ar = describeAspectRatio(aspectRatio?.width, aspectRatio?.height);
  const strategyLine =
    keyframeStrategy === "first_only"
      ? "- 当前分集关键帧策略为「仅首帧」：除非用户修改指令明确要求添加尾帧或中间帧，否则保持仅输出 1 项 role=\"first\"。"
      : keyframeStrategy === "balanced"
        ? "- 当前分集关键帧策略为「适度多帧（默认）」：3~5s 单一微动作或画外音静帧保持仅首帧；同一机位下有明显姿态/表情/道具起止反差或精准落点时配「首帧 + 尾帧」；仅 ≥7s 的核心高潮长镜配「首帧 + 中间帧（position 40~60）+ 尾帧」。若用户指令明确要求增删帧（如「只要首帧」「加个尾帧」「加个中间帧」），始终以用户指令为最高优先。"
        : "- 当前分集关键帧策略为「丰富多帧」：请积极评估本镜是否需要多关键帧——凡是 ≥6 秒且包含 2 个以上动作/剧情转折/高潮爆发的镜头，主动补齐 3 帧「首帧 + 中间帧（position 40~60）+ 尾帧」；凡是在同一机位下有明显动作位移、表情/情绪反转或道具状态变化的镜头，主动补齐 2 帧「首帧 + 尾帧」；仅 3~4s 静态微动作、画外音静帧或简单空镜保持单首帧。若用户指令明确要求（如「只要首帧」「加个尾帧」「去掉中间帧」），始终以用户指令为最高优先。";

  return [
    `【目标模型：Google Gemini 首帧图生成 / 关键帧图生成（${ar.promptLabel}满画幅静态成片截帧）】`,
    "- 支持为单个 i2v 镜头输出 1~3 张关键帧 keyframePrompts（必有 role=\"first\"，可选最多 1 张 role=\"middle\" 带 position 1~99，可选 1 张 role=\"last\"）。",
    strategyLine,
    "- 按电影/动画成片单帧截帧思维描写，严禁写成带纸边/花边/白底的插画说明。",
    "- 首帧必须写清：①景别与机位角度与前中后景景深层次；②完整饱满的场景环境与光线氛围；③各角色自然抓拍姿态、站位（三分法构图，留出后续运动空间）与表情，并沿用角色设定中的发型、服装与配饰。",
    "- 【同镜多帧红线】同一镜头内的中间帧/尾帧必须严格锁定首帧的同一机位轴线、透视关系与背景布局，只允许人物姿态、表情、道具状态与局部小位移/轻微推拉变化，严禁换机位、反打或大景别切换。",
    "- 不要写运镜过程、不要写声音/对白，严禁在画面中出现任何文字、标签、箭头、色卡或水印。",
    "- imagePrompt 字段必须与 keyframePrompts 中 role=\"first\" 的 prompt 保持一致。",
  ].join("\n");
}

const H3_VIDEO_RULES = [
  "【目标模型：MiniMax H3（Colab 同步生成画面与原生人声/音效）】",
  "- 紧扣运镜（推进/横摇/拉远等）、角色连续动作与表情变化，以及明确的声音设计。",
  "- i2v 模式紧接首帧画面，不要大段重复静态服装描写；若本镜包含中间帧和/或尾帧，videoPrompt 必须紧扣「首帧 → 中间帧 → 尾帧」的连续过渡轨迹，避免与尾帧落点冲突；ref2va 模式先简要交代场景、时间（白天/夜晚/清晨）、景别与站位，再写运镜与动作。",
  "- 严禁出现色温/灯光色调词（如「冷蓝环境光」「冷光」「暖黄灯光」「自然光」「晨光」），时间仅用白天/夜晚/清晨交代。",
  "- 【防串音与纯中文极简白描规范】严禁使用比喻/明喻修辞（如「像泄了气的皮球」「像弹簧一样」「仿佛」「宛如」）、中文拟声词/象声词（如「哗啦」「砰」「啪」「咔嚓」「哐当」「咔哒」「叮」「哔」「扑腾」「咕噜」「吱呀」「嗡嗡」「滋啦」）和抽象内心词（如「充满生无可恋」），全部改写为可拍摄的肢体幅度、运动速度、面部微表情与客观声源名词（如「双肩垮下滑靠椅背」「转椅向后急速滑出」「转椅滚轮摩擦声」）。",
  "- 推行「① 纯视觉客观动作与运镜 → ② 说话人 (S1) + 简短即时语气：<d>[Chinese] 原话</d> → ③ 尾句以『音效：』开头的客观物理音效」分区短句结构（多轮对白可按动作与对白交替，物理音效统一以 `音效：...` 收尾，供系统自动抽离进 H3 音轨槽位）。",
  "- 有对白时：只写说话人与稳定编号 (S1)/(S2) 及本镜即时语气情绪（如「有气无力地问」「情绪崩溃地大喊」），不要在正文中重复抄写角色的固定声线设定（如「偏清亮高亢的青年男声、语速偏快」——系统会自动注入音轨参数，正文中堆砌固定声线描写容易诱发旁白串词）；原话放进 <d>[Chinese] ...</d>，严禁把对白放进任何引号；台词字数匹配本镜 durationSec（约 3~4.5 字/秒），并在尾句以 `音效：` 补充客观物理音效。",
  "- 画外音/内心独白固化模板：若本镜为画外音或内心独白（画面人物不开口），默认使用单首帧微推，且正文写为：「画面人物保持静止、嘴唇全程紧闭，不张口。画外音 (S1)：<d>[Chinese] 原话</d> 音效：...」。",
  "- 改写范例（Bad → Good）：",
  "  * Bad：小林像弹簧一样弹起，转椅被撞得哗啦滑开，偏清亮高亢的青年男声大喊：<d>[Chinese] 把你网线拔了！</d> 伴随脚步扑腾声。",
  "  * Good：小林双脚猛蹬地面瞬间弹身站起，身后转椅被撞得向后急速滑出。小林 (S1) 情绪崩溃地大喊：<d>[Chinese] 把你网线拔了！</d> 音效：转椅滚轮快速滑动摩擦声与急促脚步声。",
  "- 无对白时：纯视觉描写角色动作与表情，另起一句只写客观环境底噪与细微物理音效（不要写「无对白」「无背景音」等否定词，也不要把肢体动作写成口语拟声词，防止模型读成人声）。",
  "- 只写看得见、听得见的内容；不要写字幕、caption、水印，不要写「不要字幕」这类禁令，非对白镜头避免「讲解/解说/口播/旁白」等强字幕触发词。",
].join("\n");

const SUBTITLE_RULES = [
  "【目标：成片外挂/烧录 SRT 字幕】",
  "- 与本镜 videoPrompt 中的 <d>[Chinese] ...</d> 对白原话严格一致；无对白镜头返回空字符串 \"\"。",
  "- 只写台词/旁白原文，不要加「角色名：」前缀。",
  "- 若本镜较长（如 6~10 秒）且包含多句对白或明显停顿，必须按行输出镜内相对时间戳格式：\"[0.2-3.6] 第一句\\n[4.0-8.4] 第二句\"（起止秒数严格在 0~durationSec 范围内，互不重叠，方便后期视频合成）；短镜单句可直接写纯文本或单行时间戳。",
].join("\n");

export async function refineShotContent(
  input: RefineShotInput,
  fetchImpl: typeof fetch = fetch
): Promise<ShotRefineResult> {
  const sections: string[] = [
    "你是一位资深的动画/影视分镜导演与 AI 提示词专家，负责对单个分镜进行定向优化。",
  ];

  const outputShape: string[] = [];

  const keyframeStrategy: StoryboardKeyframeStrategy =
    input.keyframeStrategy ?? "balanced";

  if (input.target === "imagePrompt" || input.target === "all") {
    sections.push(buildGeminiImageRules(keyframeStrategy, input.aspectRatio));
    outputShape.push(
      '"imagePrompt": "..."',
      '"keyframePrompts": [{"role": "first", "prompt": "..."}, {"role": "middle", "position": 50, "prompt": "..."}, {"role": "last", "prompt": "..."}]'
    );
  }
  if (input.target === "videoPrompt" || input.target === "all") {
    sections.push(H3_VIDEO_RULES);
    outputShape.push('"videoPrompt": "..."');
  }
  if (input.target === "subtitle" || input.target === "all") {
    sections.push(SUBTITLE_RULES);
    outputShape.push('"subtitle": "..."');
  }

  if (input.mode === "ref2va" && input.target === "all") {
    sections.push(
      '注意：当前镜头为 mode="ref2va"（无需关键帧图），请保持 imagePrompt 为空字符串 "" 且 keyframePrompts 为 []。'
    );
  }

  sections.push(
    `严格只返回合法 JSON，结构为：{${outputShape.join(", ")}}。不要输出 markdown 代码块或任何多余解释。`
  );

  const charLines = (input.characters ?? []).map((c) => {
    const detail = [
      c.summary?.trim(),
      c.description?.trim(),
      c.voiceProfile?.trim() ? `声线：${c.voiceProfile.trim()}` : "",
      c.outfit?.trim(),
    ]
      .filter(Boolean)
      .join("；");
    return `- ${c.name}${detail ? `（${detail}）` : ""}`;
  });

  const currentKeyframes = normalizeShotKeyframePrompts({
    imagePrompt: input.imagePrompt,
    keyframePrompts: input.keyframePrompts,
    mode: input.mode,
  });
  const keyframeSection =
    currentKeyframes.length > 0
      ? currentKeyframes
          .map(
            (kf) =>
              `- [${formatFrameAnchorLabel(kf.role, kf.position)}]：${kf.prompt || "（空）"}`
          )
          .join("\n")
      : "（无关键帧）";

  const userLines = [
    `优化目标：${input.target}`,
    input.instruction?.trim()
      ? `用户修改指令（最高优先遵从）：${input.instruction.trim()}`
      : "用户修改指令：（无，请按目标模型规范直接优化提升质量与可执行度）",
    `镜头标题：${input.title || "未命名分镜"}`,
    `镜头时长：${input.durationSec} 秒`,
    `生成模式：${input.mode}`,
    input.story?.trim() ? `所属故事概要：\n${input.story.trim()}` : null,
    input.styleHint?.trim() ? `画风要求：${input.styleHint.trim()}` : null,
    charLines.length > 0 ? `本镜/本集角色：\n${charLines.join("\n")}` : null,
    `当前关键帧提示词 (keyframePrompts)：\n${keyframeSection}`,
    `当前视频提示词 (videoPrompt)：\n${input.videoPrompt.trim() || "（空）"}`,
    `当前字幕 (subtitle)：\n${input.subtitle.trim() || "（空）"}`,
  ].filter(Boolean);

  const parsedJson = await requestTextJson({
    systemPrompt: sections.join("\n\n"),
    userPrompt: userLines.join("\n\n"),
    action: "shot_refine",
    fetchImpl,
    invalidJsonError: "AI 返回的单镜优化结果不是合法 JSON，请重试",
  });

  const validated = RefineResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("AI 返回的单镜优化字段不完整，请重试");
  }

  const out: ShotRefineResult = {};
  if (input.target === "imagePrompt" || input.target === "all") {
    if (input.mode === "ref2va" && input.target === "all") {
      out.imagePrompt = "";
      out.keyframePrompts = [];
    } else if (
      validated.data.keyframePrompts &&
      validated.data.keyframePrompts.length > 0
    ) {
      const normalized = normalizeShotKeyframePrompts({
        imagePrompt: validated.data.imagePrompt ?? input.imagePrompt,
        keyframePrompts: validated.data.keyframePrompts,
        mode: input.mode,
      });
      out.keyframePrompts = normalized;
      out.imagePrompt = getFirstKeyframePrompt(normalized, "");
    } else if (typeof validated.data.imagePrompt === "string") {
      out.imagePrompt = validated.data.imagePrompt.trim();
      if (currentKeyframes.length > 1) {
        out.keyframePrompts = normalizeShotKeyframePrompts({
          imagePrompt: out.imagePrompt,
          keyframePrompts: currentKeyframes.map((kf) =>
            kf.role === "first" ? { ...kf, prompt: out.imagePrompt! } : kf
          ),
          mode: input.mode,
        });
      }
    }
  }
  if (input.target === "videoPrompt" || input.target === "all") {
    if (typeof validated.data.videoPrompt === "string") {
      out.videoPrompt = formatH3SpokenDialogue(validated.data.videoPrompt.trim());
    }
  }
  if (input.target === "subtitle" || input.target === "all") {
    if (typeof validated.data.subtitle === "string") {
      out.subtitle = validated.data.subtitle.trim();
    }
  }

  if (
    out.imagePrompt === undefined &&
    out.videoPrompt === undefined &&
    out.subtitle === undefined
  ) {
    throw new Error("AI 未返回目标优化字段，请重试");
  }

  return out;
}
