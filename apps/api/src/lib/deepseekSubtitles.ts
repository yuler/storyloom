import type { SubtitleItem } from "@storyloom/shared";
import { z } from "zod";
import { getDeepSeekConfig } from "../config";
import { DeepSeekConfigError } from "./deepseek";

export interface SubtitleShotBrief {
  shotId: string;
  order: number;
  name: string;
  prompt: string;
  durationSec: number;
}

export interface GenerateSubtitlesInput {
  episodeName: string;
  story: string;
  characterNames: string[];
  shots: SubtitleShotBrief[];
}

const RawSubtitleResponseSchema = z.object({
  subtitles: z
    .array(
      z.object({
        shotId: z.string().min(1),
        subtitle: z.string(),
      })
    )
    .min(1),
});

export async function generateEpisodeSubtitles(
  input: GenerateSubtitlesInput,
  fetchImpl: typeof fetch = fetch
): Promise<SubtitleItem[]> {
  const { apiKey, baseUrl, model } = getDeepSeekConfig();
  if (!apiKey) {
    throw new DeepSeekConfigError(
      "未配置 DEEPSEEK_API_KEY，请在项目根目录 .env 或 .env.local 中设置后重试"
    );
  }

  const systemPrompt = [
    "你是一位擅长喜剧短视频与国漫分镜的编剧与字幕师。",
    "用户会提供故事梗概、角色名单以及按时间排列的分镜列表（含每镜的 shotId、镜名、画面动作描述、时长）。",
    "请为分镜配上自然、贴合画面动作和故事推进的中文台词或旁白字幕。每个分镜都要有适当的声音依据，但不必每个分镜都开口：",
    "1. 有对白或需要旁白的镜头，字幕长度要匹配该镜时长（3~5 秒通常 8~22 个汉字，避免过长导致观众来不及读）。",
    "2. 字幕只写台词或旁白原文，不要加「角色名：」或「人名：」前缀。多人对话时靠前后镜和画面动作区分说话人即可。纯动作、过场、空镜可以留空字符串。",
    "3. 整体从第 1 镜到最后一镜要连贯完整地讲完故事梗概里的全部笑点与转折。",
    '4. 严格只返回合法 JSON：{"subtitles": [{"shotId": "sht_xxx", "subtitle": "..."}]}，shotId 必须与输入一一对应。不要输出 markdown 代码块或多余说明。',
  ].join("\n");

  const shotLines = input.shots.map(
    (s) =>
      `- order=${s.order} | shotId="${s.shotId}" | 镜名="${s.name}" | 时长≈${s.durationSec}s | 画面动作：${s.prompt || "（无）"}`
  );

  const userLines = [
    `分集名称：${input.episodeName}`,
    input.story.trim() ? `故事梗概：\n${input.story.trim()}` : null,
    input.characterNames.length > 0
      ? `出场角色：${input.characterNames.join("、")}`
      : null,
    `分镜列表（共 ${input.shots.length} 镜）：\n${shotLines.join("\n")}`,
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
    throw new Error("DeepSeek 返回的字幕不是合法 JSON，请重试");
  }

  const validated = RawSubtitleResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的字幕字段不完整，请重试");
  }

  const byId = new Map(
    validated.data.subtitles.map((item) => [item.shotId, item.subtitle.trim()])
  );

  return input.shots.map((s) => ({
    shotId: s.shotId,
    subtitle: byId.get(s.shotId) ?? "",
  }));
}
