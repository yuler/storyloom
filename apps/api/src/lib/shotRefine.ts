import {
  formatH3SpokenDialogue,
  type ShotRefineResult,
  type ShotRefineTarget,
} from "@storyloom/shared";
import { z } from "zod";
import type { StoryboardCharacterBrief } from "./deepseekStoryboard";
import { requestTextJson } from "./textModel";

export interface RefineShotInput {
  target: ShotRefineTarget;
  instruction?: string;
  title: string;
  durationSec: number;
  mode: "i2v" | "ref2va" | "t2v";
  imagePrompt: string;
  videoPrompt: string;
  subtitle: string;
  story?: string;
  styleHint?: string;
  characters?: StoryboardCharacterBrief[];
}

const RefineResponseSchema = z.object({
  imagePrompt: z.string().optional(),
  videoPrompt: z.string().optional(),
  subtitle: z.string().optional(),
});

const GEMINI_IMAGE_RULES = [
  "【目标模型：Google Gemini 首帧图生成（16:9 满画幅静态成片截帧）】",
  "- 按电影/动画成片单帧截帧思维描写，严禁写成带纸边/花边/白底的插画说明。",
  "- 必须写清：①景别与机位角度与前中后景景深层次；②完整饱满的场景环境与光线氛围；③各角色自然抓拍姿态、站位（三分法构图，留出后续运动空间）与表情，并沿用角色设定中的发型、服装与配饰。",
  "- 不要写运镜过程、不要写声音/对白，严禁在画面中出现任何文字、标签、箭头、色卡或水印。",
].join("\n");

const H3_VIDEO_RULES = [
  "【目标模型：MiniMax H3（Colab 同步生成画面与原生人声/音效）】",
  "- 紧扣运镜（推进/横摇/拉远等）、角色连续动作与表情变化，以及明确的声音设计。",
  "- i2v 模式紧接首帧画面，不要大段重复静态服装描写；ref2va 模式先简要交代场景、时间（白天/夜晚/清晨）、景别与站位，再写运镜与动作。",
  "- 严禁出现色温/灯光色调词（如「冷蓝环境光」「冷光」「暖黄灯光」「自然光」「晨光」），时间仅用白天/夜晚/清晨交代。",
  "- 有对白时：明确写出说话人与稳定编号 (S1)/(S2)、语气情绪，原话放进 <d>[Chinese] ...</d>，严禁把对白放进任何引号；台词字数匹配本镜 durationSec（约 3~4.5 字/秒），并补充现场音效。",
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

  if (input.target === "imagePrompt" || input.target === "all") {
    sections.push(GEMINI_IMAGE_RULES);
    outputShape.push('"imagePrompt": "..."');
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
      '注意：当前镜头为 mode="ref2va"（无需首帧图），请保持 imagePrompt 为空字符串 ""。'
    );
  }

  sections.push(
    `严格只返回合法 JSON，结构为：{${outputShape.join(", ")}}。不要输出 markdown 代码块或任何多余解释。`
  );

  const charLines = (input.characters ?? []).map((c) => {
    const detail = [c.summary, c.description, c.outfit]
      .map((s) => s?.trim())
      .filter(Boolean)
      .join("；");
    return `- ${c.name}${detail ? `（${detail}）` : ""}`;
  });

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
    `当前首帧图提示词 (imagePrompt)：\n${input.imagePrompt.trim() || "（空）"}`,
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
    } else if (typeof validated.data.imagePrompt === "string") {
      out.imagePrompt = validated.data.imagePrompt.trim();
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
