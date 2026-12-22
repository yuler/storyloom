import path from "node:path";
import {
  EPISODE_BUNDLE_FORMAT_VERSION,
  formatBundleStoryboardMarkdown,
  type BundleAssetEntry,
  type BundleCharacter,
  type CanvasData,
  type CharacterGeminiPrompts,
  type CharacterImageKind,
  type CharacterOutfitPrompt,
  type EpisodeBundleManifest,
  type EpisodeStoryboard,
  type ShotMode,
} from "@storyloom/shared";
import { asc, eq, inArray } from "drizzle-orm";
import { strToU8, zipSync, type Zippable } from "fflate";
import { getAssetsDir } from "../config";
import type { AppDb } from "../db";
import {
  assets,
  characterImages,
  characterOutfits,
  characters,
  episodes,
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
    .orderBy(asc(shots.createdAt));

  const rawCanvas = parseJson<CanvasData>(ep.canvasJson, {
    nodes: [],
    edges: [],
  });
  const cleanCanvas: CanvasData = {
    ...rawCanvas,
    nodes: rawCanvas.nodes.map((node) => {
      if (node.type !== "video") return node;
      const { activeVersionId: _ignored, ...restData } = node.data ?? {};
      return { ...node, data: restData };
    }),
  };

  const storyboard = ep.storyboardJson
    ? parseJson<EpisodeStoryboard | null>(ep.storyboardJson, null)
    : null;

  // 1. Collect referenced character IDs from storyboard and canvas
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
  for (const node of cleanCanvas.nodes) {
    if (
      node.type === "character" &&
      typeof node.data?.characterId === "string"
    ) {
      charIdSet.add(node.data.characterId);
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
  const outfitRows =
    charIds.length > 0
      ? await db
          .select()
          .from(characterOutfits)
          .where(inArray(characterOutfits.characterId, charIds))
          .orderBy(
            asc(characterOutfits.sortOrder),
            asc(characterOutfits.createdAt)
          )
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
  for (const node of cleanCanvas.nodes) {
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

  const assetIds = Array.from(assetHint.keys());
  const assetRows =
    assetIds.length > 0
      ? await db.select().from(assets).where(inArray(assets.id, assetIds))
      : [];

  const zipFiles: Zippable = {};
  const usedZipPaths = new Set<string>(["manifest.json", "storyboard.md"]);
  const bundleAssets: BundleAssetEntry[] = [];
  const exportedAssetIds = new Set<string>();
  const assetsDir = getAssetsDir();

  for (const row of assetRows) {
    const absPath = path.join(assetsDir, row.relPath);
    const file = Bun.file(absPath);
    if (!(await file.exists())) continue;

    const bytes = new Uint8Array(await file.arrayBuffer());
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
    geminiPrompts: c.geminiPromptsJson
      ? parseJson<CharacterGeminiPrompts | null>(c.geminiPromptsJson, null)
      : null,
    outfits: outfitRows
      .filter((o) => o.characterId === c.id)
      .map((o) => ({
        id: o.id,
        name: o.name,
        description: o.description,
        geminiPrompt: o.geminiPromptJson
          ? parseJson<CharacterOutfitPrompt | null>(o.geminiPromptJson, null)
          : null,
        isDefault: o.isDefault,
        sortOrder: o.sortOrder,
      })),
    images: exportableCharImgs
      .filter(
        (img) => img.characterId === c.id && exportedAssetIds.has(img.assetId)
      )
      .map((img) => ({
        id: img.id,
        outfitId: img.outfitId,
        kind: img.kind as CharacterImageKind,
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
    shots: shotRows.map((s) => ({
      id: s.id,
      name: s.name,
      prompt: s.prompt,
      subtitle: s.subtitle,
      mode: s.mode as ShotMode,
      modeManual: s.modeManual,
      seed: s.seed,
      length: s.length,
    })),
    characters: bundleCharacters,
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
