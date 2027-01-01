import {
  ProjectAssetKindSchema,
  describeAspectRatio,
  type ProjectAsset,
  type ProjectAssetImage,
  type ProjectAssetKind,
} from "@storyloom/shared";
import { asc, eq, inArray, max } from "drizzle-orm";
import { z } from "zod";
import type { AppDb } from "../db";
import { projectAssetImages, projectAssets } from "../db/schema";
import { newId, nowIso } from "./ids";
import { requestTextJson } from "./textModel";

export function toProjectAssetImageDto(
  row: typeof projectAssetImages.$inferSelect
): ProjectAssetImage {
  return {
    id: row.id,
    projectAssetId: row.projectAssetId,
    label: row.label,
    assetId: row.assetId,
    assetUrl: `/api/assets/${row.assetId}/file`,
    isDefault: row.isDefault,
    createdAt: row.createdAt,
  };
}

export function toProjectAssetDto(
  row: typeof projectAssets.$inferSelect,
  images: Array<typeof projectAssetImages.$inferSelect>
): ProjectAsset {
  const parsedKind = ProjectAssetKindSchema.safeParse(row.kind);
  return {
    id: row.id,
    projectId: row.projectId,
    kind: parsedKind.success ? parsedKind.data : "scene",
    name: row.name,
    description: row.description,
    imagePrompt: row.imagePrompt,
    sortOrder: row.sortOrder,
    images: images.map(toProjectAssetImageDto),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function loadProjectAssets(
  db: AppDb,
  projectId: string
): Promise<ProjectAsset[]> {
  const rows = await db
    .select()
    .from(projectAssets)
    .where(eq(projectAssets.projectId, projectId))
    .orderBy(asc(projectAssets.sortOrder), asc(projectAssets.createdAt));

  if (rows.length === 0) return [];

  const imgRows = await db
    .select()
    .from(projectAssetImages)
    .where(
      inArray(
        projectAssetImages.projectAssetId,
        rows.map((r) => r.id)
      )
    )
    .orderBy(asc(projectAssetImages.createdAt));

  const imgsByAsset = new Map<string, typeof imgRows>();
  for (const img of imgRows) {
    const list = imgsByAsset.get(img.projectAssetId) ?? [];
    list.push(img);
    imgsByAsset.set(img.projectAssetId, list);
  }

  return rows.map((row) => toProjectAssetDto(row, imgsByAsset.get(row.id) ?? []));
}

export async function loadProjectAssetFull(
  db: AppDb,
  projectAssetId: string
): Promise<ProjectAsset | null> {
  const row = await db.query.projectAssets.findFirst({
    where: eq(projectAssets.id, projectAssetId),
  });
  if (!row) return null;
  const imgRows = await db
    .select()
    .from(projectAssetImages)
    .where(eq(projectAssetImages.projectAssetId, projectAssetId))
    .orderBy(asc(projectAssetImages.createdAt));
  return toProjectAssetDto(row, imgRows);
}

export interface ProposedProjectAsset {
  kind: ProjectAssetKind;
  name: string;
  description: string;
  imagePrompt: string;
}

/**
 * Shared authoring rule for AI-generated project assets (scene / prop / element)
 * used across scene planning, storyboard generation, and asset extraction.
 */
export function buildProjectAssetAuthoringRule(aspectPromptLabel: string): string {
  return [
    `为每个新增素材写出简洁清晰的中文 description（仅描述物体或空间本身的外观、材质、配色、结构与光影氛围，严禁出现角色姓名、手持或人物互动动作），以及给 Gemini 生成 ${aspectPromptLabel}独立设定参考图的 imagePrompt：`,
    "场景（scene）写无人物的满画幅纯净空镜与光线陈设；道具（prop）与元素（element）写单独摆放或居中特写的独立静物外观、材质质感与简洁背景；",
    "所有三类素材的 imagePrompt 都必须显式声明严格无人物、无人影、无人手握持、无任何人体部位（如 empty uninhabited space / isolated standalone object, no people, no hands, no human figures），严禁出现角色名、手部动作或无关水印标签。",
  ].join("");
}

/**
 * Upsert AI-proposed project assets into a project's library without deleting or overwriting existing ones.
 * Matches existing assets by normalized name; creates new rows only for genuinely new names.
 */
export async function appendNewProjectAssets(
  db: AppDb,
  projectId: string,
  proposed: readonly ProposedProjectAsset[]
): Promise<{
  created: ProjectAsset[];
  idByNormalizedName: Map<string, string>;
}> {
  const existing = await loadProjectAssets(db, projectId);
  const idByNormalizedName = new Map<string, string>();
  for (const item of existing) {
    idByNormalizedName.set(item.name.trim().toLowerCase(), item.id);
  }

  const [{ top }] = await db
    .select({ top: max(projectAssets.sortOrder) })
    .from(projectAssets)
    .where(eq(projectAssets.projectId, projectId));
  let nextOrder = (top ?? -1) + 1;

  const created: ProjectAsset[] = [];
  const now = nowIso();

  for (const item of proposed) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (idByNormalizedName.has(key)) continue;

    const id = newId("pas");
    const row: typeof projectAssets.$inferInsert = {
      id,
      projectId,
      kind: item.kind,
      name: cleanName,
      description: item.description.trim(),
      imagePrompt: item.imagePrompt.trim(),
      sortOrder: nextOrder++,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(projectAssets).values(row);
    idByNormalizedName.set(key, id);
    created.push(
      toProjectAssetDto(
        {
          id,
          projectId,
          kind: item.kind,
          name: cleanName,
          description: item.description.trim(),
          imagePrompt: item.imagePrompt.trim(),
          sortOrder: row.sortOrder ?? 0,
          createdAt: now,
          updatedAt: now,
        },
        []
      )
    );
  }

  return { created, idByNormalizedName };
}

const ExtractAssetsResponseSchema = z.object({
  existingAssetIds: z.array(z.string()).optional().default([]),
  newAssets: z
    .array(
      z.object({
        kind: ProjectAssetKindSchema.optional().default("scene"),
        name: z.string().trim().min(1),
        description: z.string().optional().default(""),
        imagePrompt: z.string().optional().default(""),
      })
    )
    .optional()
    .default([]),
});

export interface ExtractEpisodeProjectAssetsInput {
  story: string;
  projectDescription?: string;
  shots?: ReadonlyArray<{ name: string; imagePrompt: string; prompt: string }>;
  stylePrefix?: string;
  styleSuffix?: string;
  styleHint?: string;
  existingAssets: ReadonlyArray<Pick<ProjectAsset, "id" | "kind" | "name" | "description">>;
  aspectRatio?: { width?: number | null; height?: number | null };
}

export interface ExtractEpisodeProjectAssetsResult {
  existingAssetIds: string[];
  newAssets: ProposedProjectAsset[];
}

export async function extractEpisodeProjectAssets(
  input: ExtractEpisodeProjectAssetsInput,
  fetchImpl: typeof fetch = fetch
): Promise<ExtractEpisodeProjectAssetsResult> {
  const styleParts = [
    input.stylePrefix?.trim(),
    input.styleHint?.trim(),
    input.styleSuffix?.trim(),
  ].filter(Boolean);

  const existingLines =
    input.existingAssets.length > 0
      ? input.existingAssets.map(
          (a) =>
            `- id="${a.id}"，类型="${a.kind}"，名称="${a.name}"${a.description.trim() ? `（${a.description.trim()}）` : ""}`
        )
      : ["（该项目素材库目前为空）"];

  const shotLines =
    input.shots && input.shots.length > 0
      ? input.shots.map(
          (s, i) =>
            `${i + 1}. ${s.name}：${s.imagePrompt.trim() || s.prompt.trim()}`
        )
      : [];

  const ar = describeAspectRatio(
    input.aspectRatio?.width,
    input.aspectRatio?.height
  );
  const systemPrompt = [
    "你是一位资深的动画/影视美术指导，负责在生成剧集关键帧之前，为项目沉淀关键的基础视觉素材（场景/地点、核心道具、特殊元素），确保跨镜头视觉高度一致。",
    "分类定义：",
    "- scene：反复出现或核心的场景/地点（如客厅、办公室、街角咖啡馆、夜雨天台）",
    "- prop：跨镜出现或剧情核心的道具/物件（如复古翻盖手机、神秘笔记本、特定茶杯）",
    "- element：特殊视觉元素（如品牌/店铺招牌、车辆、特效图腾、宠物/机械装置等）",
    "【克制原则（非常重要）】：",
    "1. 优先复用「项目已有素材」：只要已有素材能覆盖本集需求，把它的 id 放进 existingAssetIds，严禁重复创建同名或近义新素材。",
    "2. 本集新增素材（newAssets）必须严格克制：只提取跨镜头复用或对画面一致性至关重要的核心素材，每集通常只新增 2~6 个；一次性路过背景或普通小物件绝不建档。",
    `3. ${buildProjectAssetAuthoringRule(ar.promptLabel)}`,
    `严格只返回合法 JSON，结构为：{"existingAssetIds": ["pas_xxx"], "newAssets": [{"kind": "scene|prop|element", "name": "简短名称", "description": "视觉设定描述", "imagePrompt": "给 Gemini 的 ${ar.label} 设定图提示词"}]}。不要输出 markdown 代码块或任何多余解释。`,
  ].join("\n");

  const userLines = [
    input.projectDescription?.trim()
      ? `项目背景 / 世界观设定：\n${input.projectDescription.trim()}`
      : null,
    input.story.trim() ? `故事概要：\n${input.story.trim()}` : null,
    shotLines.length > 0 ? `已有分镜画面参考：\n${shotLines.join("\n")}` : null,
    styleParts.length > 0 ? `项目画风要求：${styleParts.join("；")}` : null,
    `项目已有素材库：\n${existingLines.join("\n")}`,
  ].filter(Boolean);

  const parsedJson = await requestTextJson({
    systemPrompt,
    userPrompt: userLines.join("\n\n"),
    action: "project_assets_extract",
    fetchImpl,
  });

  const validated = ExtractAssetsResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("AI 返回的素材提取结果格式异常，请重试");
  }

  const validExistingIds = new Set(input.existingAssets.map((a) => a.id));
  const existingAssetIds = Array.from(
    new Set(validated.data.existingAssetIds.filter((id) => validExistingIds.has(id)))
  );

  return {
    existingAssetIds,
    newAssets: validated.data.newAssets.map((a) => ({
      kind: a.kind,
      name: a.name.trim(),
      description: a.description.trim(),
      imagePrompt: a.imagePrompt.trim(),
    })),
  };
}
