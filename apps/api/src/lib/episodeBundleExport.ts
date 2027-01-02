import path from "node:path";
import {
  EPISODE_BUNDLE_FORMAT_VERSION,
  formatBundleStoryboardMarkdown,
  type BundleAssetEntry,
  type BundleCharacter,
  type BundleProjectAsset,
  type CanvasData,
  type CharacterGeminiPrompts,
  type CharacterImageKind,
  type EpisodeBundleManifest,
  type EpisodeStoryboard,
  type ProjectAssetKind,
  type ShotMode,
  type ShotReviewStatus,
} from "@storyloom/shared";
import { asc, eq, inArray } from "drizzle-orm";
import { strToU8, zipSync, type Zippable } from "fflate";
import type { AppDb } from "../db";
import { getAssetStore } from "./assetStore";
import { listEpisodeScenes, toSceneDto } from "./sceneCanvas";
import {
  assets,
  characterImages,
  characters,
  episodes,
  projectAssetImages,
  projectAssets,
  projects,
  shots,
} from "../db/schema";
import {
  BUNDLE_MIME_TO_EXT,
  BundleError,
  sanitizeBundleSegment,
  uniqueZipPath,
} from "./episodeBundle";
import { nowIso, parseJson } from "./ids";
import { parseShotProjectAssetIds } from "./storyboardSync";

export async function exportEpisodeBundle(
  db: AppDb,
  episodeId: string
): Promise<{
  filename: string;
  bytes: Uint8Array;
  manifest: EpisodeBundleManifest;
}> {
  const ep = await db.query.episodes.findFirst({
    where: eq(episodes.id, episodeId),
  });
  if (!ep) throw new BundleError("Episode not found", 404);

  const project = await db.query.projects.findFirst({
    where: eq(projects.id, ep.projectId),
  });
  const shotRows = await db
    .select()
    .from(shots)
    .where(eq(shots.episodeId, episodeId))
    .orderBy(asc(shots.sortOrder), asc(shots.createdAt));

  const sceneRows = await listEpisodeScenes(db, episodeId);
  const cleanCanvasData = (raw: CanvasData): CanvasData => ({
    ...raw,
    nodes: raw.nodes.map((node) => {
      if (node.type !== "video") return node;
      const { activeVersionId: _ignored, ...restData } = node.data ?? {};
      return { ...node, data: restData };
    }),
  });
  const rawCanvas = parseJson<CanvasData>(ep.canvasJson, {
    nodes: [],
    edges: [],
  });
  const cleanCanvas = cleanCanvasData(rawCanvas);
  const cleanedScenes = sceneRows.map((sc) => {
    const dto = toSceneDto(sc);
    return {
      ...dto,
      canvas: cleanCanvasData(dto.canvas),
    };
  });
  const allCanvases = [cleanCanvas, ...cleanedScenes.map((s) => s.canvas)];

  const storyboard = ep.storyboardJson
    ? parseJson<EpisodeStoryboard | null>(ep.storyboardJson, null)
    : null;

  // 1. Collect referenced character IDs from storyboard, episode canvas, and scene canvases
  const charIdSet = new Set<string>();
  if (storyboard) {
    for (const id of storyboard.characterIds) charIdSet.add(id);
    for (const id of Object.keys(storyboard.characterImageMap ?? {})) {
      charIdSet.add(id);
    }
    for (const s of storyboard.shots) {
      for (const id of s.characterIds) charIdSet.add(id);
    }
  }
  for (const sc of cleanedScenes) {
    for (const id of sc.characterIds) charIdSet.add(id);
  }
  for (const cv of allCanvases) {
    for (const node of cv.nodes) {
      if (
        node.type === "character" &&
        typeof node.data?.characterId === "string"
      ) {
        charIdSet.add(node.data.characterId);
      }
    }
  }

  const charIds = Array.from(charIdSet);
  const charRows =
    charIds.length > 0
      ? await db
          .select()
          .from(characters)
          .where(inArray(characters.id, charIds))
          .orderBy(asc(characters.sortOrder), asc(characters.createdAt))
      : [];
  const imgRows =
    charIds.length > 0
      ? await db
          .select()
          .from(characterImages)
          .where(inArray(characterImages.characterId, charIds))
          .orderBy(asc(characterImages.createdAt))
      : [];

  // Exclude `real` photos for privacy
  const exportableCharImgs = imgRows.filter((img) => img.kind !== "real");

  // 1b. Collect referenced project assets from storyboard & shots
  const projAssetIdSet = new Set<string>([
    ...(storyboard?.projectAssetIds ?? []),
    ...Object.keys(storyboard?.projectAssetImageMap ?? {}),
    ...(storyboard?.shots.flatMap((s) => s.projectAssetIds ?? []) ?? []),
    ...shotRows.flatMap((s) => parseShotProjectAssetIds(s)),
  ]);
  const projAssetIds = Array.from(projAssetIdSet);
  const projAssetRows =
    projAssetIds.length > 0
      ? await db
          .select()
          .from(projectAssets)
          .where(inArray(projectAssets.id, projAssetIds))
          .orderBy(asc(projectAssets.sortOrder), asc(projectAssets.createdAt))
      : [];
  const projAssetImgRows =
    projAssetIds.length > 0
      ? await db
          .select()
          .from(projectAssetImages)
          .where(inArray(projectAssetImages.projectAssetId, projAssetIds))
          .orderBy(asc(projectAssetImages.createdAt))
      : [];

  // 2. Collect all asset IDs and preferred zip path hints
  const assetHint = new Map<string, string>();

  if (storyboard) {
    for (const s of storyboard.shots) {
      if (s.imageAssetId && !assetHint.has(s.imageAssetId)) {
        const orderPad = String(s.order).padStart(2, "0");
        assetHint.set(
          s.imageAssetId,
          `assets/storyboard/${orderPad}_${sanitizeBundleSegment(s.title, "shot")}`
        );
      }
    }
  }
  for (const cv of allCanvases) {
    for (const node of cv.nodes) {
      if (node.type === "image" && typeof node.data?.assetId === "string") {
        const aid = node.data.assetId;
        if (!assetHint.has(aid)) {
          const label =
            typeof node.data.label === "string"
              ? node.data.label
              : typeof node.data.filename === "string"
                ? path.parse(node.data.filename).name
                : aid;
          assetHint.set(
            aid,
            `assets/canvas/${sanitizeBundleSegment(label, "image")}`
          );
        }
      }
    }
  }
  for (const sc of cleanedScenes) {
    if (sc.bgmAssetId && !assetHint.has(sc.bgmAssetId)) {
      assetHint.set(
        sc.bgmAssetId,
        `assets/audio/${sanitizeBundleSegment(sc.title, "bgm")}`
      );
    }
  }
  const charNameById = new Map(charRows.map((c) => [c.id, c.name]));
  for (const img of exportableCharImgs) {
    if (!assetHint.has(img.assetId)) {
      const cName = sanitizeBundleSegment(
        charNameById.get(img.characterId) ?? img.characterId,
        "character"
      );
      const label = sanitizeBundleSegment(`${img.kind}_${img.label}`, img.kind);
      assetHint.set(img.assetId, `assets/characters/${cName}/${label}`);
    }
  }

  const projAssetNameById = new Map(projAssetRows.map((a) => [a.id, a.name]));
  for (const img of projAssetImgRows) {
    if (!assetHint.has(img.assetId)) {
      const aName = sanitizeBundleSegment(
        projAssetNameById.get(img.projectAssetId) ?? img.projectAssetId,
        "asset"
      );
      const label = sanitizeBundleSegment(img.label, "image");
      assetHint.set(img.assetId, `assets/project-assets/${aName}/${label}`);
    }
  }

  const assetIds = Array.from(assetHint.keys());
  const assetRows =
    assetIds.length > 0
      ? await db.select().from(assets).where(inArray(assets.id, assetIds))
      : [];

  const zipFiles: Zippable = {};
  const usedZipPaths = new Set<string>(["manifest.json", "storyboard.md"]);
  const bundleAssets: BundleAssetEntry[] = [];
  const exportedAssetIds = new Set<string>();
  const assetStore = getAssetStore();

  for (const row of assetRows) {
    const bytes = await assetStore.readBytes(row.relPath);
    if (!bytes) continue;
    const ext =
      path.extname(row.filename).toLowerCase() ||
      path.extname(row.relPath).toLowerCase() ||
      BUNDLE_MIME_TO_EXT[row.mimeType] ||
      "";
    const hintBase = assetHint.get(row.id) ?? `assets/${row.id}`;
    const zipPath = uniqueZipPath(`${hintBase}${ext}`, usedZipPaths);

    // Store images uncompressed (level: 0) for fast packing
    zipFiles[zipPath] = [bytes, { level: 0 }];
    bundleAssets.push({
      id: row.id,
      filename: row.filename,
      mimeType: row.mimeType,
      size: bytes.byteLength,
      zipPath,
    });
    exportedAssetIds.add(row.id);
  }

  const bundleCharacters: BundleCharacter[] = charRows.map((c) => ({
    id: c.id,
    name: c.name,
    summary: c.summary,
    description: c.description,
    voiceProfile: c.voiceProfile,
    geminiPrompts: c.geminiPromptsJson
      ? parseJson<CharacterGeminiPrompts | null>(c.geminiPromptsJson, null)
      : null,
    outfits: [],
    images: exportableCharImgs
      .filter(
        (img) => img.characterId === c.id && exportedAssetIds.has(img.assetId)
      )
      .map((img) => ({
        id: img.id,
        kind: (img.kind === "outfit"
          ? "portrait"
          : img.kind) as CharacterImageKind,
        label: img.label,
        assetId: img.assetId,
        isDefault: img.isDefault,
      })),
  }));

  const bundleProjectAssets: BundleProjectAsset[] = projAssetRows.map((a) => ({
    id: a.id,
    kind: (a.kind === "prop" || a.kind === "element"
      ? a.kind
      : "scene") as ProjectAssetKind,
    name: a.name,
    description: a.description,
    imagePrompt: a.imagePrompt,
    images: projAssetImgRows
      .filter(
        (img) =>
          img.projectAssetId === a.id && exportedAssetIds.has(img.assetId)
      )
      .map((img) => ({
        id: img.id,
        label: img.label,
        assetId: img.assetId,
        isDefault: img.isDefault,
      })),
  }));

  const manifest: EpisodeBundleManifest = {
    formatVersion: EPISODE_BUNDLE_FORMAT_VERSION,
    exportedAt: nowIso(),
    ...(project
      ? {
          sourceProject: {
            id: project.id,
            name: project.name,
            description: project.description,
            stylePrefix: project.stylePrefix,
            styleSuffix: project.styleSuffix,
            defaults: parseJson(project.defaultsJson, {}),
          },
        }
      : {}),
    episode: {
      id: ep.id,
      name: ep.name,
      defaults: parseJson(ep.defaultsJson, {}),
      canvas: cleanCanvas,
      storyboard,
    },
    scenes: cleanedScenes.map((dto) => ({
      id: dto.id,
      sortOrder: dto.sortOrder,
      title: dto.title,
      summary: dto.summary,
      location: dto.location,
      targetDurationSec: dto.targetDurationSec ?? null,
      characterIds: dto.characterIds,
      characterOutfits: dto.characterOutfits ?? {},
      projectAssetIds: dto.projectAssetIds,
      canvas: dto.canvas,
      bgmAssetId: dto.bgmAssetId ?? null,
      bgmVolume: dto.bgmVolume,
      transitionOut: dto.transitionOut,
    })),
    shots: shotRows.map((s) => ({
      id: s.id,
      sceneId: s.sceneId ?? null,
      sortOrder: s.sortOrder,
      name: s.name,
      imagePrompt: s.imagePrompt,
      keyframePrompts: parseJson(s.keyframePromptsJson, []),
      projectAssetIds: parseShotProjectAssetIds(s),
      prompt: s.prompt,
      subtitle: s.subtitle,
      mode: s.mode as ShotMode,
      modeManual: s.modeManual,
      seed: s.seed,
      seedLocked: Boolean(s.seedLocked),
      continueFromPrev: Boolean(s.continueFromPrev),
      length: s.length,
      reviewStatus: (s.reviewStatus || "unreviewed") as ShotReviewStatus,
      reviewNote: s.reviewNote ?? "",
      reviewUpdatedAt: s.reviewUpdatedAt ?? null,
    })),
    characters: bundleCharacters,
    projectAssets: bundleProjectAssets,
    assets: bundleAssets,
  };

  const manifestText = JSON.stringify(manifest, null, 2);
  const storyboardMd = formatBundleStoryboardMarkdown(manifest);
  zipFiles["manifest.json"] = [strToU8(manifestText), { level: 6 }];
  zipFiles["storyboard.md"] = [strToU8(storyboardMd), { level: 6 }];

  const bytes = zipSync(zipFiles);
  const safeName = sanitizeBundleSegment(ep.name, ep.id);
  return {
    filename: `${safeName}.zip`,
    bytes,
    manifest,
  };
}
