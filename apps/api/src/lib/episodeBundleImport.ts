import path from "node:path";
import {
  EpisodeBundleManifestSchema,
  type CanvasData,
  type EpisodeStoryboard,
  type ImportEpisodeBundleResult,
  type ShotMode,
} from "@storyloom/shared";
import { asc, eq } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import type { AppDb } from "../db";
import { AssetUploadError, resolveSafeAssetType } from "./assets";
import { getAssetStore } from "./assetStore";
import { migrateEpisodeScenes } from "../db/migrateScenes";
import { migrateLegacyStoryboards } from "../db/migrateStoryboard";
import {
  assets,
  characterImages,
  characters,
  episodes,
  projectAssetImages,
  projectAssets,
  projects,
  scenes,
  shots,
} from "../db/schema";
import { BUNDLE_MIME_TO_EXT, BundleError } from "./episodeBundle";
import { newId, nowIso } from "./ids";
import { toShotDto } from "./storyboardSync";

function uniqueEpisodeName(baseName: string, existingNames: string[]): string {
  const taken = new Set(existingNames.map((n) => n.trim()));
  const trimmed = baseName.trim() || "导入的分集";
  if (!taken.has(trimmed)) return trimmed;
  const first = `${trimmed} (导入)`;
  if (!taken.has(first)) return first;
  let i = 2;
  while (taken.has(`${trimmed} (导入 ${i})`)) i += 1;
  return `${trimmed} (导入 ${i})`;
}

const MAX_BUNDLE_ZIP_BYTES = 200 * 1024 * 1024;
const MAX_BUNDLE_ENTRIES = 5000;
const MAX_BUNDLE_ENTRY_BYTES = 100 * 1024 * 1024;
const MAX_BUNDLE_TOTAL_UNCOMPRESSED_BYTES = 500 * 1024 * 1024;

export async function importEpisodeBundle(
  db: AppDb,
  projectId: string,
  zipBytes: Uint8Array
): Promise<ImportEpisodeBundleResult> {
  if (zipBytes.byteLength > MAX_BUNDLE_ZIP_BYTES) {
    throw new BundleError(
      `分集包大小超出上限（最大 ${Math.round(MAX_BUNDLE_ZIP_BYTES / (1024 * 1024))} MB）`,
      413
    );
  }
  const project = await db.query.projects.findFirst({
    where: eq(projects.id, projectId),
  });
  if (!project) throw new BundleError("Project not found", 404);

  let unzipped: Record<string, Uint8Array>;
  let entryCount = 0;
  let totalUncompressed = 0;
  let zipLimitError: string | null = null;
  try {
    unzipped = unzipSync(zipBytes, {
      filter: (file) => {
        entryCount += 1;
        if (entryCount > MAX_BUNDLE_ENTRIES) {
          zipLimitError = `分集包内文件数量超过上限（最多 ${MAX_BUNDLE_ENTRIES} 个）`;
          return false;
        }
        if (file.originalSize > MAX_BUNDLE_ENTRY_BYTES) {
          zipLimitError = `分集包内单个文件解压大小超过上限（${file.name}）`;
          return false;
        }
        totalUncompressed += file.originalSize;
        if (totalUncompressed > MAX_BUNDLE_TOTAL_UNCOMPRESSED_BYTES) {
          zipLimitError = `分集包解压后总大小超过安全上限（${Math.round(MAX_BUNDLE_TOTAL_UNCOMPRESSED_BYTES / (1024 * 1024))} MB）`;
          return false;
        }
        return true;
      },
    });
  } catch {
    throw new BundleError("无效的 ZIP 压缩包文件", 400);
  }
  if (zipLimitError) {
    throw new BundleError(zipLimitError, 413);
  }

  const manifestRaw = unzipped["manifest.json"];
  if (!manifestRaw) {
    throw new BundleError("压缩包中缺少 manifest.json", 400);
  }

  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(strFromU8(manifestRaw));
  } catch {
    throw new BundleError("manifest.json 不是有效的 JSON", 400);
  }

  const parsed = EpisodeBundleManifestSchema.safeParse(manifestJson);
  if (!parsed.success) {
    throw new BundleError(
      `分集包格式校验失败：${parsed.error.issues[0]?.message ?? "未知错误"}`,
      400
    );
  }
  const manifest = parsed.data;
  const bundleAssetById = new Map(manifest.assets.map((a) => [a.id, a]));
  const assetIdMap = new Map<string, { id: string; url: string }>();
  const assetStore = getAssetStore();
  const now = nowIso();

  async function importAsset(
    oldAssetId: string
  ): Promise<{ id: string; url: string } | null> {
    const cached = assetIdMap.get(oldAssetId);
    if (cached) return cached;

    const entry = bundleAssetById.get(oldAssetId);
    if (!entry) return null;

    // Guard against path traversal in zipPath
    const normalized = path.posix.normalize(entry.zipPath);
    if (normalized.startsWith("..") || path.posix.isAbsolute(normalized)) {
      return null;
    }

    const fileBytes = unzipped[entry.zipPath] ?? unzipped[normalized];
    if (!fileBytes) return null;

    const newAssetId = newId("ast");
    let safeType: { mimeType: string; ext: string };
    try {
      safeType = resolveSafeAssetType(entry.filename, entry.mimeType, fileBytes);
    } catch (err) {
      if (err instanceof AssetUploadError) {
        return null;
      }
      throw err;
    }
    const ext =
      safeType.ext ||
      path.extname(normalized).toLowerCase() ||
      BUNDLE_MIME_TO_EXT[safeType.mimeType] ||
      "";
    const relPath = `${newAssetId}${ext}`;
    await assetStore.put(relPath, fileBytes, safeType.mimeType);

    await db.insert(assets).values({
      id: newAssetId,
      filename: entry.filename,
      mimeType: safeType.mimeType,
      size: fileBytes.byteLength,
      relPath,
      createdAt: now,
    });

    const mapped = { id: newAssetId, url: `/api/assets/${newAssetId}/file` };
    assetIdMap.set(oldAssetId, mapped);
    return mapped;
  }

  // 1. Resolve global characters (smart reuse by ID -> trimmed name; never mutate existing)
  const existingChars = await db.select().from(characters);
  const existingCharImgs = await db.select().from(characterImages);
  const existingById = new Map(existingChars.map((c) => [c.id, c]));
  const existingByName = new Map(
    existingChars.map((c) => [c.name.trim(), c])
  );
  const existingImgsByCharId = new Map<
    string,
    Array<typeof characterImages.$inferSelect>
  >();
  for (const img of existingCharImgs) {
    const list = existingImgsByCharId.get(img.characterId) ?? [];
    list.push(img);
    existingImgsByCharId.set(img.characterId, list);
  }

  const charIdMap = new Map<string, string>();
  const charImgIdMap = new Map<string, string>();
  const charactersCreated: string[] = [];
  const charactersReused: string[] = [];
  let nextCharSortOrder =
    existingChars.reduce((max, c) => Math.max(max, c.sortOrder), -1) + 1;

  for (const bChar of manifest.characters) {
    const matched =
      existingById.get(bChar.id) ?? existingByName.get(bChar.name.trim());

    if (matched) {
      charIdMap.set(bChar.id, matched.id);
      charactersReused.push(matched.name);
      const localImgs = existingImgsByCharId.get(matched.id) ?? [];
      for (const bImg of bChar.images) {
        const mappedImg =
          localImgs.find((li) => li.id === bImg.id) ??
          localImgs.find(
            (li) => li.kind === bImg.kind && li.label === bImg.label
          ) ??
          localImgs.find((li) => li.kind === bImg.kind && li.isDefault) ??
          localImgs.find((li) => li.kind === bImg.kind);
        if (mappedImg) {
          charImgIdMap.set(bImg.id, mappedImg.id);
        }
      }
      continue;
    }

    const newCharId = newId("chr");
    const newCharRow = {
      id: newCharId,
      name: bChar.name,
      summary: bChar.summary,
      description: bChar.description,
      voiceProfile: bChar.voiceProfile ?? "",
      sortOrder: nextCharSortOrder++,
      geminiPromptsJson: bChar.geminiPrompts
        ? JSON.stringify(bChar.geminiPrompts)
        : null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(characters).values(newCharRow);
    existingById.set(newCharId, newCharRow);
    existingByName.set(bChar.name.trim(), newCharRow);
    charIdMap.set(bChar.id, newCharId);
    charactersCreated.push(bChar.name);

    const outfitNameById = new Map(
      bChar.outfits.map((o) => [o.id, o.name.trim()])
    );
    let assignedDefaultPortrait = false;
    for (const bImg of bChar.images) {
      const importedAsset = await importAsset(bImg.assetId);
      if (!importedAsset) continue;
      const newImgId = newId("cimg");
      charImgIdMap.set(bImg.id, newImgId);
      const outfitName = bImg.outfitId ? outfitNameById.get(bImg.outfitId) : "";
      const isPlaceholderLabel = ["", "默认形象", "服装照片", "outfit"].includes(
        bImg.label.trim()
      );
      const label =
        isPlaceholderLabel && outfitName && outfitName !== "默认服装"
          ? outfitName
          : bImg.label;
      const isDefault =
        bImg.kind === "portrait"
          ? bImg.isDefault && !assignedDefaultPortrait
          : bImg.isDefault;
      if (bImg.kind === "portrait" && isDefault) {
        assignedDefaultPortrait = true;
      }
      await db.insert(characterImages).values({
        id: newImgId,
        characterId: newCharId,
        outfitId: null,
        kind: bImg.kind,
        label,
        assetId: importedAsset.id,
        isDefault,
        createdAt: now,
      });
    }
  }

  // 1b. Resolve project-level assets (merge by ID or normalized name into target project)
  const existingProjAssets = await db
    .select()
    .from(projectAssets)
    .where(eq(projectAssets.projectId, projectId));
  const existingProjAssetImgs =
    existingProjAssets.length > 0
      ? await db.select().from(projectAssetImages)
      : [];
  const projAssetById = new Map(existingProjAssets.map((a) => [a.id, a]));
  const projAssetByName = new Map(
    existingProjAssets.map((a) => [a.name.trim().toLowerCase(), a])
  );
  const existingProjImgsById = new Map<
    string,
    Array<typeof projectAssetImages.$inferSelect>
  >();
  for (const img of existingProjAssetImgs) {
    const list = existingProjImgsById.get(img.projectAssetId) ?? [];
    list.push(img);
    existingProjImgsById.set(img.projectAssetId, list);
  }

  const projAssetIdMap = new Map<string, string>();
  const projAssetImgIdMap = new Map<string, string>();
  let nextProjAssetOrder =
    existingProjAssets.reduce((m, a) => Math.max(m, a.sortOrder), -1) + 1;

  for (const bAsset of manifest.projectAssets ?? []) {
    const matched =
      projAssetById.get(bAsset.id) ??
      projAssetByName.get(bAsset.name.trim().toLowerCase());

    if (matched) {
      projAssetIdMap.set(bAsset.id, matched.id);
      const localImgs = existingProjImgsById.get(matched.id) ?? [];
      for (const bImg of bAsset.images) {
        const mappedImg =
          localImgs.find((li) => li.id === bImg.id) ??
          localImgs.find((li) => li.label === bImg.label) ??
          localImgs.find((li) => li.isDefault) ??
          localImgs[0];
        if (mappedImg) {
          projAssetImgIdMap.set(bImg.id, mappedImg.id);
        }
      }
      continue;
    }

    const newProjAssetId = newId("pas");
    const newRow = {
      id: newProjAssetId,
      projectId,
      kind: bAsset.kind,
      name: bAsset.name,
      description: bAsset.description,
      imagePrompt: bAsset.imagePrompt,
      sortOrder: nextProjAssetOrder++,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(projectAssets).values(newRow);
    projAssetById.set(newProjAssetId, newRow);
    projAssetByName.set(bAsset.name.trim().toLowerCase(), newRow);
    projAssetIdMap.set(bAsset.id, newProjAssetId);

    let assignedDefault = false;
    for (const bImg of bAsset.images) {
      const importedAsset = await importAsset(bImg.assetId);
      if (!importedAsset) continue;
      const newImgId = newId("pimg");
      projAssetImgIdMap.set(bImg.id, newImgId);
      const isDefault = bImg.isDefault && !assignedDefault;
      if (isDefault) assignedDefault = true;
      await db.insert(projectAssetImages).values({
        id: newImgId,
        projectAssetId: newProjAssetId,
        label: bImg.label,
        assetId: importedAsset.id,
        isDefault,
        createdAt: now,
      });
    }
  }

  // 2. Create new Episode under target project
  const existingEps = await db
    .select()
    .from(episodes)
    .where(eq(episodes.projectId, projectId));
  const newEpisodeId = newId("ep");
  const episodeName = uniqueEpisodeName(
    manifest.episode.name,
    existingEps.map((e) => e.name)
  );
  const sortOrder = existingEps.length;

  await db.insert(episodes).values({
    id: newEpisodeId,
    projectId,
    name: episodeName,
    sortOrder,
    defaultsJson: JSON.stringify(manifest.episode.defaults ?? {}),
    canvasJson: JSON.stringify({ nodes: [], edges: [] }),
    storyboardJson: null,
    lastExportJson: null,
    createdAt: now,
    updatedAt: now,
  });

  // 2b. Create Scenes (if present in bundle) before Shots so shots.sceneId maps cleanly
  const sceneIdMap = new Map<string, string>();
  const bundleScenes = manifest.scenes ?? [];
  for (let idx = 0; idx < bundleScenes.length; idx++) {
    const bScene = bundleScenes[idx]!;
    const newSceneId = newId("scn");
    sceneIdMap.set(bScene.id, newSceneId);
    const importedBgm = bScene.bgmAssetId
      ? await importAsset(bScene.bgmAssetId)
      : null;
    const mappedOutfits: Record<
      string,
      { portraitImageId?: string | null; outfitImageId?: string | null }
    > = {};
    for (const [oldCid, styling] of Object.entries(
      bScene.characterOutfits ?? {}
    )) {
      const newCid = charIdMap.get(oldCid);
      if (!newCid) continue;
      mappedOutfits[newCid] = {
        ...(styling.portraitImageId
          ? { portraitImageId: charImgIdMap.get(styling.portraitImageId) ?? null }
          : {}),
        ...(styling.outfitImageId
          ? { outfitImageId: charImgIdMap.get(styling.outfitImageId) ?? null }
          : {}),
      };
    }
    await db.insert(scenes).values({
      id: newSceneId,
      episodeId: newEpisodeId,
      sortOrder: bScene.sortOrder ?? idx,
      title: bScene.title,
      summary: bScene.summary ?? "",
      location: bScene.location ?? "",
      targetDurationSec: bScene.targetDurationSec ?? null,
      characterIdsJson: JSON.stringify(
        Array.from(
          new Set(
            (bScene.characterIds ?? [])
              .map((id) => charIdMap.get(id))
              .filter((id): id is string => Boolean(id))
          )
        )
      ),
      characterOutfitsJson: JSON.stringify(mappedOutfits),
      projectAssetIdsJson: JSON.stringify(
        Array.from(
          new Set(
            (bScene.projectAssetIds ?? [])
              .map((id) => projAssetIdMap.get(id))
              .filter((id): id is string => Boolean(id))
          )
        )
      ),
      canvasJson: JSON.stringify({ nodes: [], edges: [] }),
      bgmAssetId: importedBgm?.id ?? null,
      bgmVolume: bScene.bgmVolume ?? 0.25,
      transitionOut: bScene.transitionOut ?? "none",
      createdAt: now,
      updatedAt: now,
    });
  }

  // 3. Create Shots
  const shotIdMap = new Map<string, string>();
  const createdShots: Array<typeof shots.$inferSelect> = [];
  for (let idx = 0; idx < manifest.shots.length; idx++) {
    const bShot = manifest.shots[idx];
    const newShotId = newId("sht");
    shotIdMap.set(bShot.id, newShotId);
    const mappedSceneId = bShot.sceneId
      ? (sceneIdMap.get(bShot.sceneId) ?? null)
      : null;
    const shotRow = {
      id: newShotId,
      episodeId: newEpisodeId,
      sceneId: mappedSceneId,
      sortOrder: bShot.sortOrder ?? idx,
      name: bShot.name,
      imagePrompt: bShot.imagePrompt ?? "",
      keyframePromptsJson: JSON.stringify(bShot.keyframePrompts ?? []),
      projectAssetIdsJson: JSON.stringify(
        Array.from(
          new Set(
            (bShot.projectAssetIds ?? [])
              .map((id) => projAssetIdMap.get(id))
              .filter((id): id is string => Boolean(id))
          )
        )
      ),
      prompt: bShot.prompt,
      subtitle: bShot.subtitle,
      mode: bShot.mode,
      modeManual: bShot.modeManual,
      seed: bShot.seed,
      seedLocked: Boolean(bShot.seedLocked),
      continueFromPrev: Boolean(bShot.continueFromPrev),
      length: bShot.length ?? null,
      reviewStatus: bShot.reviewStatus ?? "unreviewed",
      reviewNote: bShot.reviewNote ?? "",
      reviewUpdatedAt: bShot.reviewUpdatedAt ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(shots).values(shotRow);
    createdShots.push(shotRow);
  }

  // 4. Remap Storyboard
  let remappedStoryboard: EpisodeStoryboard | null = null;
  if (manifest.episode.storyboard) {
    const sb = manifest.episode.storyboard;
    const mappedCharIds = Array.from(
      new Set(
        sb.characterIds
          .map((id) => charIdMap.get(id))
          .filter((id): id is string => Boolean(id))
      )
    );
    const mappedCharImgMap: Record<string, string> = {};
    for (const [oldCharId, oldImgId] of Object.entries(
      sb.characterImageMap ?? {}
    )) {
      const newCid = charIdMap.get(oldCharId);
      const newIid = charImgIdMap.get(oldImgId);
      if (newCid && newIid) {
        mappedCharImgMap[newCid] = newIid;
      }
    }

    const mappedProjAssetIds = Array.from(
      new Set(
        (sb.projectAssetIds ?? [])
          .map((id) => projAssetIdMap.get(id))
          .filter((id): id is string => Boolean(id))
      )
    );
    const mappedProjAssetImgMap: Record<string, string> = {};
    for (const [oldAid, oldImgId] of Object.entries(
      sb.projectAssetImageMap ?? {}
    )) {
      const newAid = projAssetIdMap.get(oldAid);
      const newIid = projAssetImgIdMap.get(oldImgId);
      if (newAid && newIid) {
        mappedProjAssetImgMap[newAid] = newIid;
      }
    }

    const mappedShots = [];
    for (const s of sb.shots) {
      const importedImg = s.imageAssetId
        ? await importAsset(s.imageAssetId)
        : null;
      mappedShots.push({
        ...s,
        characterIds: Array.from(
          new Set(
            s.characterIds
              .map((id) => charIdMap.get(id))
              .filter((id): id is string => Boolean(id))
          )
        ),
        projectAssetIds: Array.from(
          new Set(
            (s.projectAssetIds ?? [])
              .map((id) => projAssetIdMap.get(id))
              .filter((id): id is string => Boolean(id))
          )
        ),
        imageAssetId: importedImg?.id ?? null,
        imageAssetUrl: importedImg?.url ?? null,
        syncedShotId: s.syncedShotId
          ? (shotIdMap.get(s.syncedShotId) ?? null)
          : null,
      });
    }

    remappedStoryboard = {
      ...sb,
      characterIds: mappedCharIds,
      characterImageMap: mappedCharImgMap,
      projectAssetIds: mappedProjAssetIds,
      projectAssetImageMap: mappedProjAssetImgMap,
      shots: mappedShots,
      updatedAt: now,
    };
  }

  // 5. Remap Canvas (episode + per-scene canvases)
  async function remapCanvasData(sourceCanvas: CanvasData): Promise<CanvasData> {
    const remappedNodes = [];
    for (const node of sourceCanvas.nodes) {
      if (node.type === "character") {
        const oldCid =
          typeof node.data?.characterId === "string"
            ? node.data.characterId
            : "";
        const newCid = charIdMap.get(oldCid) ?? oldCid;
        const nextData: Record<string, unknown> = {
          ...node.data,
          characterId: newCid,
        };
        if (Array.isArray(node.data?.imageIds)) {
          const mappedIds = node.data.imageIds
            .map((id) =>
              typeof id === "string" ? charImgIdMap.get(id) : undefined
            )
            .filter((id): id is string => Boolean(id));
          if (mappedIds.length > 0) {
            nextData.imageIds = mappedIds;
          } else {
            delete nextData.imageIds;
          }
        }
        if (typeof node.data?.imageId === "string") {
          const mappedId = charImgIdMap.get(node.data.imageId);
          if (mappedId) {
            nextData.imageId = mappedId;
          } else {
            delete nextData.imageId;
          }
        }
        remappedNodes.push({ ...node, data: nextData });
        continue;
      }

      if (node.type === "image") {
        const oldAid =
          typeof node.data?.assetId === "string" ? node.data.assetId : null;
        const imported = oldAid ? await importAsset(oldAid) : null;
        const nextData: Record<string, unknown> = { ...node.data };
        if (imported) {
          nextData.assetId = imported.id;
          nextData.assetUrl = imported.url;
        } else {
          delete nextData.assetId;
          delete nextData.assetUrl;
        }
        remappedNodes.push({ ...node, data: nextData });
        continue;
      }

      if (node.type === "shot") {
        const oldSid =
          typeof node.data?.shotId === "string" ? node.data.shotId : "";
        remappedNodes.push({
          ...node,
          data: {
            ...node.data,
            shotId: shotIdMap.get(oldSid) ?? oldSid,
          },
        });
        continue;
      }

      if (node.type === "video") {
        const { activeVersionId: _ignored, ...restData } = node.data ?? {};
        remappedNodes.push({ ...node, data: restData });
        continue;
      }

      remappedNodes.push(node);
    }

    return {
      ...sourceCanvas,
      nodes: remappedNodes,
    };
  }

  const remappedCanvas = await remapCanvasData(manifest.episode.canvas);

  for (const bScene of bundleScenes) {
    const newSceneId = sceneIdMap.get(bScene.id);
    if (!newSceneId) continue;
    const remappedSceneCanvas = await remapCanvasData(bScene.canvas);
    await db
      .update(scenes)
      .set({
        canvasJson: JSON.stringify(remappedSceneCanvas),
        updatedAt: now,
      })
      .where(eq(scenes.id, newSceneId));
  }

  await db
    .update(episodes)
    .set({
      canvasJson: JSON.stringify(remappedCanvas),
      storyboardJson: remappedStoryboard
        ? JSON.stringify(remappedStoryboard)
        : null,
      updatedAt: now,
    })
    .where(eq(episodes.id, newEpisodeId));

  // If importing a legacy bundle whose storyboard contained shots[], merge them into unified shots + canvas.
  if (remappedStoryboard && remappedStoryboard.shots.length > 0) {
    await migrateLegacyStoryboards(db);
  }
  await migrateEpisodeScenes(db);

  const finalEp = await db.query.episodes.findFirst({
    where: eq(episodes.id, newEpisodeId),
  });
  const finalShots = await db
    .select()
    .from(shots)
    .where(eq(shots.episodeId, newEpisodeId))
    .orderBy(asc(shots.sortOrder), asc(shots.createdAt));

  return {
    episode: {
      id: newEpisodeId,
      projectId,
      name: episodeName,
      sortOrder,
      defaults: manifest.episode.defaults ?? {},
      canvas: finalEp
        ? (JSON.parse(finalEp.canvasJson) as CanvasData)
        : remappedCanvas,
      storyboard: finalEp?.storyboardJson
        ? (JSON.parse(finalEp.storyboardJson) as EpisodeStoryboard)
        : remappedStoryboard,
      lastExport: null,
      shots: finalShots.map((s) => ({
        ...toShotDto(s),
        mode: s.mode as ShotMode,
      })),
      createdAt: now,
      updatedAt: now,
    },
    summary: {
      episodeName,
      shotsCreated: finalShots.length,
      assetsImported: assetIdMap.size,
      charactersCreated,
      charactersReused,
    },
  };
}
