import type { StoryboardShotPlan } from "@storyloom/shared";
import { z } from "zod";
import { getDeepSeekConfig } from "../config";
import { DeepSeekConfigError } from "./deepseek";
import { newId } from "./ids";

export interface StoryboardCharacterBrief {
  id: string;
  name: string;
  description: string;
  outfit: string;
}

export interface GenerateStoryboardInput {
  story: string;
  durationSec: number;
  shotCount?: number | null;
  stylePrefix?: string;
  styleSuffix?: string;
  styleHint?: string;
  characters: StoryboardCharacterBrief[];
}

const RawShotSchema = z.object({
  title: z.string().trim().min(1),
  durationSec: z.coerce.number().positive(),
  characterIds: z.array(z.string()).optional().default([]),
  characterNames: z.array(z.string()).optional().default([]),
  imagePrompt: z.string().trim().min(1),
  videoPrompt: z.string().trim().min(1),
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

  const targetCountText = input.shotCount
    ? `严格拆分为 ${input.shotCount} 个分镜镜头，所有镜头 durationSec 之和尽量贴近 ${input.durationSec} 秒。`
    : `请根据目标总时长 ${input.durationSec} 秒自动规划合理的分镜数量（通常每镜 3~5 秒，总时长之和尽量贴近 ${input.durationSec} 秒）。`;

  const systemPrompt = [
    "你是一位资深的动画/影视分镜导演与 AI 视觉提示词专家。",
    "用户会提供一段故事概要、目标总时长（秒）、可选分镜数、出场角色设定与画风要求。",
    targetCountText,
    "请为每个分镜同时产出两份互补的中文提示词：",
    "1. imagePrompt（给 Gemini 生成 16:9 静态首帧分镜图）：重点写清镜头景别/构图、场景环境、光线氛围、画面中各角色的静态姿态/站位/表情，并严格沿用角色设定中的发型、服装与配饰细节，确保与角色设定图一致。不要写运镜过程、不要写声音/对白，不要在画面中出现文字或水印。",
    "2. videoPrompt（给 AI 视频模型基于该首帧图做 i2v 动态生成）：紧接该首帧画面，重点描述镜头运动（推进/摇镜/跟随等）、角色接下来的连续动作与表情变化、光影/环境动态以及必要的台词或音效氛围（不要重复大段静态服装介绍）。若有对白，只描述角色口型动作与人声台词，严禁要求画面出现字幕、底部对白文字、弹幕或水印。",
    "同时请保持相邻镜头之间的叙事衔接、空间连贯、时间与光线一致性。",
    "对于每个镜头，请用 characterIds 标注本镜出场的角色 ID（必须从用户提供的角色列表中选取；若无角色出场则填 []）。",
    '严格只返回合法 JSON，结构为：{"shots": [{"title": "简短镜名", "durationSec": 4, "characterIds": ["chr_xxx"], "imagePrompt": "...", "videoPrompt": "..."}]}。不要输出 markdown 代码块或任何多余解释。',
  ].join("\n");

  const characterLines =
    input.characters.length > 0
      ? input.characters.map((c) => {
          const details = [
            c.outfit.trim() ? `穿搭：${c.outfit.trim()}` : null,
            c.description.trim() ? `设定：${c.description.trim()}` : null,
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
    `目标总时长：${input.durationSec} 秒`,
    input.shotCount ? `指定分镜数：${input.shotCount} 镜` : null,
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

    return {
      id: newId("sb"),
      order: idx + 1,
      title: shot.title,
      durationSec: Math.round(shot.durationSec * 10) / 10,
      characterIds: Array.from(matchedIds),
      imagePrompt: shot.imagePrompt,
      videoPrompt: shot.videoPrompt,
      imageAssetId: null,
      imageAssetUrl: null,
      syncedShotId: null,
    };
  });
}
