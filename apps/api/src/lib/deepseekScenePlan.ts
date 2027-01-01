import {
  describeAspectRatio,
  ProjectAssetKindSchema,
  SceneTransitionSchema,
  type ProjectAssetKind,
  type SceneTransition,
} from "@storyloom/shared";
import { z } from "zod";
import {
  buildProjectAssetAuthoringRule,
  type ProposedProjectAsset,
} from "./projectAssets";
import { requestTextJson } from "./textModel";

export interface ScenePlanCharacterBrief {
  id: string;
  name: string;
  summary?: string;
  description: string;
}

export interface ScenePlanProjectAssetBrief {
  id: string;
  kind: ProjectAssetKind;
  name: string;
  description: string;
}

export interface PlanEpisodeScenesInput {
  story: string;
  projectDescription?: string;
  totalDurationSec?: number | null;
  sceneCount?: number | null;
  characters: ScenePlanCharacterBrief[];
  projectAssets?: ScenePlanProjectAssetBrief[];
  aspectRatio?: { width?: number | null; height?: number | null };
}

export interface PlannedScene {
  title: string;
  summary: string;
  location: string;
  targetDurationSec: number;
  characterIds: string[];
  projectAssetIds: string[];
  proposedAssetNames: string[];
  transitionOut: SceneTransition;
}

export interface PlanEpisodeScenesResult {
  scenes: PlannedScene[];
  newProjectAssets: ProposedProjectAsset[];
}

const RawProposedAssetSchema = z.object({
  kind: ProjectAssetKindSchema.optional().default("scene"),
  name: z.string().trim().min(1),
  description: z.string().optional().default(""),
  imagePrompt: z.string().optional().default(""),
});

const RawSceneSchema = z.object({
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  location: z.string().optional().default(""),
  targetDurationSec: z.coerce.number().positive().optional().default(90),
  characterIds: z.array(z.string()).optional().default([]),
  characterNames: z.array(z.string()).optional().default([]),
  projectAssetIds: z.array(z.string()).optional().default([]),
  projectAssetNames: z.array(z.string()).optional().default([]),
  transitionOut: SceneTransitionSchema.optional().default("none"),
});

const ScenePlanResponseSchema = z.object({
  newProjectAssets: z.array(RawProposedAssetSchema).optional().default([]),
  scenes: z.array(RawSceneSchema).min(1),
});

export async function planEpisodeScenes(
  input: PlanEpisodeScenesInput,
  fetchImpl: typeof fetch = fetch
): Promise<PlanEpisodeScenesResult> {
  const aspect = describeAspectRatio(
    input.aspectRatio?.width,
    input.aspectRatio?.height
  );

  const hasDuration =
    input.totalDurationSec != null && input.totalDurationSec > 0;
  const hasCount = input.sceneCount != null && input.sceneCount > 0;

  const targetRule =
    hasCount && hasDuration
      ? `严格拆分为 ${input.sceneCount} 个场次（Scene），各场 targetDurationSec 之和贴近 ${input.totalDurationSec} 秒（每场建议 45~150 秒，对应 10~25 个镜头）。`
      : hasCount
        ? `严格拆分为 ${input.sceneCount} 个场次（Scene），根据每场剧情冲突密度自行分配合理时长（建议 45~150 秒/场）。`
        : hasDuration
          ? `总目标时长约 ${input.totalDurationSec} 秒，请按剧情时空转换与情绪起承转合拆分为合适数量的场次（每场建议 60~120 秒，例如 600 秒拆 5~8 场）。`
          : "未指定总时长与场次数，请按剧本时空转换与剧情节拍合理拆分为 2~8 个场次（每场建议 60~120 秒）。";

  const systemPrompt = [
    "你是一名专业短剧/影视编剧与分场导演，负责把整集剧本或故事大纲拆解为结构化的「场次表（Scenes）」，供后续逐场生成详细分镜。",
    `当前画幅：${aspect.promptLabel}。`,
    "【拆场原则】",
    `1. ${targetRule}`,
    "2. 同一时间、同一地点内的连续冲突归为同一场；发生明显地点切换、时间跳跃或剧情重大转折时开启新场次。",
    "3. 每场的 summary 必须足够具体：写清本场开场状态、核心冲突推进、关键台词要点与结尾钩子/落点，使下一阶段分镜导演仅看 summary 就能写出完整 15~25 镜分镜。",
    `4. 优先复用已有项目素材（scene/prop/element）；仅对跨多场出现的核心场景/关键道具在 newProjectAssets 中提出新增，保持克制。${buildProjectAssetAuthoringRule(aspect.promptLabel)}`,
    "5. transitionOut：常规快切用 \"none\"，明显时间跳跃或大转场用 \"fade_black\"。",
    "【输出格式】严格输出 JSON 对象，不含任何 Markdown 包裹：",
    '{ "newProjectAssets": [{ "kind": "scene"|"prop"|"element", "name": "...", "description": "...", "imagePrompt": "..." }], "scenes": [{ "title": "第 1 场 · ...", "location": "地点 · 时间段", "targetDurationSec": 90, "summary": "...", "characterIds": [], "characterNames": [], "projectAssetIds": [], "projectAssetNames": [], "transitionOut": "none"|"fade_black" }] }',
  ].join("\n");

  const charBlock =
    input.characters.length > 0
      ? input.characters
          .map(
            (c) =>
              `- [${c.id}] ${c.name}：${[c.summary, c.description].filter(Boolean).join(" / ")}`
          )
          .join("\n")
      : "（未指定角色）";

  const assetBlock =
    input.projectAssets && input.projectAssets.length > 0
      ? input.projectAssets
          .map((a) => `- [${a.id}] (${a.kind}) ${a.name}：${a.description}`)
          .join("\n")
      : "（暂无已有素材）";

  const userPrompt = [
    input.projectDescription?.trim()
      ? `【项目背景】\n${input.projectDescription.trim()}`
      : null,
    `【可用角色】\n${charBlock}`,
    `【已有项目素材】\n${assetBlock}`,
    `【整集剧本 / 故事大纲】\n${input.story.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const rawJson = await requestTextJson({
    systemPrompt,
    userPrompt,
    temperature: 0.6,
    action: "storyboard_generate",
    fetchImpl,
    invalidJsonError: "AI 返回的分场 JSON 格式无效，请重试",
  });

  const parsed = ScenePlanResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new Error(
      `AI 分场输出不符合约定结构：${parsed.error.issues[0]?.message ?? "unknown"}`
    );
  }

  const charIdSet = new Set(input.characters.map((c) => c.id));
  const charIdByName = new Map(
    input.characters.map((c) => [c.name.trim().toLowerCase(), c.id])
  );
  const assetIdSet = new Set((input.projectAssets ?? []).map((a) => a.id));
  const assetIdByName = new Map(
    (input.projectAssets ?? []).map((a) => [a.name.trim().toLowerCase(), a.id])
  );

  const plannedScenes: PlannedScene[] = parsed.data.scenes.map((s, idx) => {
    const resolvedCharIds = new Set<string>();
    for (const cid of s.characterIds) {
      if (charIdSet.has(cid)) resolvedCharIds.add(cid);
    }
    for (const cname of s.characterNames) {
      const matched = charIdByName.get(cname.trim().toLowerCase());
      if (matched) resolvedCharIds.add(matched);
    }

    const resolvedAssetIds = new Set<string>();
    const proposedAssetNames: string[] = [];
    for (const aid of s.projectAssetIds) {
      if (assetIdSet.has(aid)) resolvedAssetIds.add(aid);
    }
    for (const aname of s.projectAssetNames) {
      const matched = assetIdByName.get(aname.trim().toLowerCase());
      if (matched) resolvedAssetIds.add(matched);
      else if (aname.trim()) proposedAssetNames.push(aname.trim());
    }

    const clampedDur = Math.max(
      15,
      Math.min(300, Math.round(s.targetDurationSec))
    );
    return {
      title: s.title || `第 ${idx + 1} 场`,
      summary: s.summary,
      location: s.location,
      targetDurationSec: clampedDur,
      characterIds: Array.from(resolvedCharIds),
      projectAssetIds: Array.from(resolvedAssetIds),
      proposedAssetNames,
      transitionOut: s.transitionOut,
    };
  });

  const newProjectAssets: ProposedProjectAsset[] =
    parsed.data.newProjectAssets.map((a) => ({
      kind: a.kind,
      name: a.name,
      description: a.description,
      imagePrompt: a.imagePrompt,
    }));

  return {
    scenes: plannedScenes,
    newProjectAssets,
  };
}
