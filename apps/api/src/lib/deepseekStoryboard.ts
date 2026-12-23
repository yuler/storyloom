import {
  MAX_SHOT_REF_IMAGES,
  StoryboardShotModeSchema,
  formatH3SpokenDialogue,
  type StoryboardModeStrategy,
  type StoryboardShotMode,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { z } from "zod";
import { getDeepSeekConfig } from "../config";
import { DeepSeekConfigError } from "./deepseek";
import { newId } from "./ids";

export interface StoryboardCharacterBrief {
  id: string;
  name: string;
  summary?: string;
  description: string;
  outfit?: string;
}

export interface GenerateStoryboardInput {
  story: string;
  durationSec?: number | null;
  shotCount?: number | null;
  modeStrategy?: StoryboardModeStrategy;
  stylePrefix?: string;
  styleSuffix?: string;
  styleHint?: string;
  characters: StoryboardCharacterBrief[];
}

const RawShotSchema = z.object({
  title: z.string().trim().min(1),
  durationSec: z.coerce.number().positive(),
  mode: StoryboardShotModeSchema.optional().default("i2v"),
  characterIds: z.array(z.string()).optional().default([]),
  characterNames: z.array(z.string()).optional().default([]),
  imagePrompt: z.string().optional().default(""),
  videoPrompt: z.string().trim().min(1),
  subtitle: z.string().optional().default(""),
});

const DeepSeekStoryboardResponseSchema = z.object({
  shots: z.array(RawShotSchema).min(1),
});

export async function generateEpisodeStoryboard(
  input: GenerateStoryboardInput,
  fetchImpl: typeof fetch = fetch
): Promise<StoryboardShotPlan[]> {
  const { apiKey, baseUrl, model } = getDeepSeekConfig();
  if (!apiKey) {
    throw new DeepSeekConfigError(
      "未配置 DEEPSEEK_API_KEY，请在项目根目录 .env 或 .env.local 中设置后重试"
    );
  }

  const modeStrategy: StoryboardModeStrategy = input.modeStrategy ?? "i2v";
  const hasCharacters = input.characters.length > 0;
  const hasDuration = input.durationSec != null && input.durationSec > 0;
  const hasShotCount = input.shotCount != null && input.shotCount > 0;

  const targetCountText =
    hasShotCount && hasDuration
      ? `严格拆分为 ${input.shotCount} 个分镜镜头，所有镜头 durationSec 之和尽量贴近 ${input.durationSec} 秒（单镜 durationSec 只能在 3~5 之间）。`
      : hasShotCount
        ? `严格拆分为 ${input.shotCount} 个分镜镜头，每镜 durationSec 只能在 3~5 秒之间，请根据各镜剧情与节奏自行决定每镜时长。`
        : hasDuration
          ? `请根据目标总时长 ${input.durationSec} 秒自动规划合理的分镜数量（每镜 durationSec 只能在 3~5 秒之间，总时长之和尽量贴近 ${input.durationSec} 秒）。`
          : "未指定分镜数量与目标总时长，请根据故事概要的剧情内容、叙事节奏与转折完整度，自主决定最合适的分镜数量与每镜时长（单镜 durationSec 只能在 3~5 秒之间），不强行凑数或压缩剧情。";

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

  const systemPrompt = [
    "你是一位资深的动画/影视分镜导演、喜剧编剧与 AI 音视频提示词专家（目标视频模型为 MiniMax H3，会同步生成画面与原生人声/音效）。",
    "用户会提供故事概要、可选的目标总时长（秒）与分镜数、出场角色设定与画风要求。",
    targetCountText,
    modeStrategyRule,
    "请为每个分镜输出 mode、imagePrompt、videoPrompt 与 subtitle：",
    "1. imagePrompt：",
    "   - 当 mode=\"i2v\" 时必填（给 Gemini 生成 16:9 静态首帧图）：按「电影/动画成片单帧截帧（满画幅无边框）」的镜头思维来写，严禁写成带纸边/花边/白底的插画说明。每镜必须写清：①景别与机位角度（如侧面微俯中景、过肩近景、低角度微仰等）与镜头景深/前中后景层次（如前景虚化遮挡物体、清晰主体、柔和虚化背景）；②完整饱满的场景环境与光线氛围；③各角色处于动作进行中的自然抓拍姿态、站位（如三分法构图，为后续视频运动与视线方向留出呼吸空间，避免正面呆板摆拍）与表情，并严格沿用角色设定中的发型、服装与配饰细节。不要写运镜过程、不要写声音/对白，不要在画面中出现任何文字、标签、箭头、色卡或水印。",
    "   - 当 mode=\"ref2va\" 时留空字符串 \"\"（该模式直接用角色参考图生成视频，无需首帧图）。",
    "2. videoPrompt（给 MiniMax H3 同步生成画面与原生声音，极其重要）：",
    "   - 当 mode=\"i2v\" 时：紧接首帧画面，写运镜（推进/横摇/拉远等）、角色连续动作与表情变化，以及明确的声音设计（不要重复大段静态服装介绍）。",
    "   - 当 mode=\"ref2va\" 时：因没有首帧图，必须先交代清楚场景环境、时间（白天/夜晚/清晨等）、镜头景别与角色站位，再写运镜、连续动作、表情变化以及明确的声音设计（角色外貌会由参考图提供，无需冗长重复穿搭）。",
    "   - videoPrompt 不要写色温、灯光颜色或光线色调。严禁出现「冷蓝环境光」「冷蓝光线」「冷蓝色环境光」「屏幕冷光」「冷光」「暖黄灯光」「自然光」「晨光」这类布光词。时间用白天/夜晚/清晨交代即可；光线氛围只写在 imagePrompt。",
    "   - 【声音与台词硬性规范】每个分镜都必须有适当的声音：有人开口就写清原话，没人开口就写清现场音效和环境底噪。对白按镜头需要安排，不要整集都无对白，也不要每个分镜都强行开口。",
    "     * 严禁写「张嘴说话」「诉说着什么」「大喊」「聊了几句」这类没有原话的虚指！",
    "     * MiniMax H3 会把引号里的文字当成画面上要画出来的字。对白一旦写成 “……” 「……」 \"……\"，就容易把台词画进画面。声音要保留，成片字幕后期再叠。",
    "     * 有对白的镜头：必须明确写出说话人、语气/情绪，并给说话人稳定编号 (S1)/(S2)。原话必须放进 <d>[Chinese] ...</d>。说话人、动作、语气写在标签外面。示例：原野 (S1) 从困惑转为惊讶，大声问：<d>[Chinese] 啥？不是早就确定小棉袄了吗，咋突然变卦了？</d>",
    "     * 严禁把对白放进任何引号。引号只允许用于画面里真实可见的招牌、标签文字。台词长度匹配镜头时长（3~5 秒约 8~22 字），并补充具体现场音效（如玻璃杯碰撞、手机提示音、椅子挪动、笑声等）。",
    "     * 知识讲解、情绪转折、人物互动优先给短对白；纯动作、过场、空镜、书写或操作过程可以无对白。",
    "     * 无对白的镜头：必须明确写「无对白，」并写清具体现场环境音或动作音效（如「无对白，只有手机消息叮咚声、轻微叹气声和客厅环境底噪。」），防止模型乱编含糊人声。",
    "     * 描写通知或声音时用具象画面动作与纯听觉描述（如「手机在桌面连续震动并发出提示音」），避免在手机/屏幕描写旁堆砌「此起彼伏」「红光闪烁」等四字成语，防止模型把抽象词画成漂浮气泡文字。",
    "     * videoPrompt 只写看得见、听得见的内容。不要写字幕、caption、水印，也不要写「不要字幕」这类禁令。",
    "3. subtitle（用于成片外挂/烧录字幕）：",
    "   - 必须与本镜 videoPrompt 里 <d> 标签中的原话严格对应（无对白镜头填 \"\"；有对白时只写台词原文，不要加「角色名：」或「人名：」前缀）。字幕只写在 subtitle 字段，不要写进 videoPrompt。",
    "【单镜时长规则】每个镜头的 durationSec 必须在 3~5 秒之间，严禁超过 5 秒（视频模型超过 5 秒容易出现主体漂移与角色不一致）。偶尔需要长镜头、慢镜头或氛围镜头时，仍然把 durationSec 设为 5，不要加长数值；改为在 videoPrompt 里用时间感更长的描述来表现，如「缓慢持续的推进」「长镜头跟随」「镜头长时间停留」「动作舒缓拉长」「一镜到底般连续不切」，并配合更少的动作变化、更慢的节奏。需要更长的叙事时请拆成相邻的多个镜头，不要用加大 durationSec 来实现。",
    "同时请保持相邻镜头之间的叙事衔接、空间连贯与时间一致性。",
    "对于每个镜头，请用 characterIds 标注本镜出场的角色 ID（必须从用户提供的角色列表中选取；若无角色出场则填 []）。",
    '严格只返回合法 JSON，结构为：{"shots": [{"title": "简短镜名", "durationSec": 4, "mode": "i2v", "characterIds": ["chr_xxx"], "imagePrompt": "...", "videoPrompt": "...", "subtitle": "..."}]}。不要输出 markdown 代码块或任何多余解释。',
  ].join("\n");

  const characterLines =
    input.characters.length > 0
      ? input.characters.map((c) => {
          const details = [
            c.summary?.trim() ? `简介：${c.summary.trim()}` : null,
            c.description.trim() ? `设定：${c.description.trim()}` : null,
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

  const userLines = [
    `故事概要：\n${input.story.trim()}`,
    hasDuration ? `目标总时长：${input.durationSec} 秒` : null,
    hasShotCount ? `指定分镜数：${input.shotCount} 镜` : null,
    styleParts.length > 0 ? `画风与风格要求：${styleParts.join("；")}` : null,
    `可选出场角色：\n${characterLines.join("\n")}`,
  ].filter(Boolean);

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userLines.join("\n\n") },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw new Error(`DeepSeek API 请求失败 (${response.status}): ${errText}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawContent = payload.choices?.[0]?.message?.content?.trim();
  if (!rawContent) {
    throw new Error("DeepSeek API 返回内容为空");
  }

  const cleaned = rawContent
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new Error("DeepSeek 返回的内容不是合法 JSON，请重试");
  }

  const validated = DeepSeekStoryboardResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的分镜字段不完整，请重试");
  }

  const validIds = new Set(input.characters.map((c) => c.id));
  const idByName = new Map(input.characters.map((c) => [c.name.trim(), c.id]));

  return validated.data.shots.map((shot, idx) => {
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

    const characterIds = Array.from(matchedIds);
    const canRef2va =
      characterIds.length >= 1 && characterIds.length <= MAX_SHOT_REF_IMAGES;
    let resolvedMode: StoryboardShotMode = shot.mode;
    if (modeStrategy === "i2v" || !canRef2va) {
      resolvedMode = "i2v";
    } else if (modeStrategy === "ref2va") {
      resolvedMode = "ref2va";
    }

    return {
      id: newId("sb"),
      order: idx + 1,
      title: shot.title,
      durationSec: Math.min(5, Math.round(shot.durationSec * 10) / 10),
      mode: resolvedMode,
      characterIds,
      characterOutfitOverrides: {},
      imagePrompt: resolvedMode === "ref2va" ? "" : shot.imagePrompt.trim(),
      videoPrompt: formatH3SpokenDialogue(shot.videoPrompt),
      subtitle: shot.subtitle.trim(),
      imageAssetId: null,
      imageAssetUrl: null,
      syncedShotId: null,
    };
  });
}
