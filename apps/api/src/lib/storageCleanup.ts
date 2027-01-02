import type {
  StorageCleanupRequest,
  StorageCleanupResult,
} from "@storyloom/shared";
import { inArray } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  assets,
  characterImages,
  episodes,
  generations,
  projectAssetImages,
  scenes,
  shots,
} from "../db/schema";
import { getAssetStore } from "./assetStore";
import { parseJson } from "./ids";
import {
  collectEpisodeAssetRefs,
  resolveActiveGenerationId,
} from "./storageRefs";

const ORPHAN_GRACE_MS = 10 * 60_000;

export async function runStorageCleanup(
  db: AppDb,
  req: StorageCleanupRequest,
  isRendering?: (generationId: string) => boolean
): Promise<StorageCleanupResult> {
  const actionSet = new Set(req.actions);
  const dryRun = Boolean(req.dryRun);
  const includeStorageOrphans = req.includeStorageOrphans ?? true;

  const [
    assetRows,
    episodeRows,
    sceneRows,
    shotRows,
    genRows,
    charImgRows,
    projImgRows,
  ] = await Promise.all([
    db.select().from(assets),
    db.select().from(episodes),
    db.select().from(scenes),
    db.select().from(shots),
    db.select().from(generations),
    db.select().from(characterImages),
    db.select().from(projectAssetImages),
  ]);

  const assetById = new Map(assetRows.map((a) => [a.id, a]));
  const episodeById = new Map(episodeRows.map((e) => [e.id, e]));
  const shotById = new Map(shotRows.map((s) => [s.id, s]));
  const scenesByEpisode = new Map<string, typeof sceneRows>();
  for (const sc of sceneRows) {
    const list = scenesByEpisode.get(sc.episodeId) ?? [];
    list.push(sc);
    scenesByEpisode.set(sc.episodeId, list);
  }

  // Determine which shots fall within the requested scope (global / project / episode)
  const scopedShotIds = new Set<string>();
  for (const shot of shotRows) {
    const ep = episodeById.get(shot.episodeId);
    if (!ep) continue;
    if (req.episodeId && ep.id !== req.episodeId) continue;
    if (req.projectId && ep.projectId !== req.projectId) continue;
    scopedShotIds.add(shot.id);
  }

  // Collect all non-generation references (never delete assets referenced here!)
  const protectedNonGenAssetIds = new Set<string>();
  const activeVersionByShotId = new Map<string, string>();
  for (const ep of episodeRows) {
    const refs = collectEpisodeAssetRefs(ep, scenesByEpisode.get(ep.id));
    for (const id of refs.allReferencedAssetIds) {
      protectedNonGenAssetIds.add(id);
    }
    for (const [shotId, activeId] of refs.activeVersionByShotId) {
      activeVersionByShotId.set(shotId, activeId);
    }
  }
  for (const img of charImgRows) protectedNonGenAssetIds.add(img.assetId);
  for (const img of projImgRows) protectedNonGenAssetIds.add(img.assetId);

  // Protect assets referenced by queued or running generation snapshots.
  for (const g of genRows) {
    if (g.status !== "queued" && g.status !== "running" && !isRendering?.(g.id)) {
      continue;
    }
    const snap = parseJson<Record<string, unknown>>(g.paramsSnapshotJson, {});
    if (typeof snap.refImageAssetId === "string" && snap.refImageAssetId) {
      protectedNonGenAssetIds.add(snap.refImageAssetId);
    }
    if (typeof snap.lastFrameAssetId === "string" && snap.lastFrameAssetId) {
      protectedNonGenAssetIds.add(snap.lastFrameAssetId);
    }
    if (Array.isArray(snap.refImageAssetIds)) {
      for (const id of snap.refImageAssetIds) {
        if (typeof id === "string" && id) protectedNonGenAssetIds.add(id);
      }
    }
    if (Array.isArray(snap.middleFrames)) {
      for (const mf of snap.middleFrames) {
        const aid = (mf as { assetId?: unknown })?.assetId;
        if (typeof aid === "string" && aid) protectedNonGenAssetIds.add(aid);
      }
    }
  }

  // Group generations by shot to resolve active generation per shot
  const gensByShot = new Map<string, typeof genRows>();
  for (const g of genRows) {
    const list = gensByShot.get(g.shotId) ?? [];
    list.push(g);
    gensByShot.set(g.shotId, list);
  }

  const targetDiscardedGenIds = new Set<string>();
  const targetHistoricalGenIds = new Set<string>();

  for (const [shotId, shotGens] of gensByShot) {
    if (!scopedShotIds.has(shotId)) continue;
    const activeGenId = resolveActiveGenerationId(
      shotGens,
      activeVersionByShotId.get(shotId)
    );

    for (const g of shotGens) {
      // Never touch queued/running or currently rendering generations
      if (
        g.status === "queued" ||
        g.status === "running" ||
        isRendering?.(g.id)
      ) {
        continue;
      }
      if (g.discardedAt) {
        if (actionSet.has("discarded")) {
          targetDiscardedGenIds.add(g.id);
        }
      } else if (g.id !== activeGenId && g.status === "done") {
        if (actionSet.has("historical")) {
          targetHistoricalGenIds.add(g.id);
        }
      }
    }
  }

  const allTargetGenIds = new Set<string>([
    ...targetDiscardedGenIds,
    ...targetHistoricalGenIds,
  ]);

  // Remaining generation asset references after removing target generations
  const remainingGenAssetIds = new Set<string>();
  for (const g of genRows) {
    if (!allTargetGenIds.has(g.id) && g.assetId) {
      remainingGenAssetIds.add(g.assetId);
    }
  }

  // Compute freed assets for discarded & historical buckets (without double-counting)
  const assetsToDeleteById = new Map<string, (typeof assetRows)[number]>();
  const breakdown = {
    discarded: { count: 0, bytes: 0 },
    historical: { count: 0, bytes: 0 },
    orphans: { count: 0, bytes: 0 },
  };

  for (const g of genRows) {
    if (!allTargetGenIds.has(g.id)) continue;
    const bucket = targetDiscardedGenIds.has(g.id) ? "discarded" : "historical";
    breakdown[bucket].count += 1;

    if (g.assetId) {
      const asset = assetById.get(g.assetId);
      if (
        asset &&
        !protectedNonGenAssetIds.has(asset.id) &&
        !remainingGenAssetIds.has(asset.id) &&
        !assetsToDeleteById.has(asset.id)
      ) {
        assetsToDeleteById.set(asset.id, asset);
        breakdown[bucket].bytes += asset.size;
      }
    }
  }

  // Orphans cleanup (global scope only unless caller explicitly requested orphans)
  const storageOrphanPathsToDelete: Array<{ relPath: string; size: number }> =
    [];
  if (actionSet.has("orphans")) {
    const nowMs = Date.now();
    const allCurrentGenAssetIds = new Set<string>(
      genRows.map((g) => g.assetId).filter((id): id is string => Boolean(id))
    );
    for (const asset of assetRows) {
      const createdMs = Date.parse(asset.createdAt);
      if (Number.isFinite(createdMs) && nowMs - createdMs < ORPHAN_GRACE_MS) {
        continue;
      }
      if (
        !protectedNonGenAssetIds.has(asset.id) &&
        !allCurrentGenAssetIds.has(asset.id) &&
        !assetsToDeleteById.has(asset.id)
      ) {
        assetsToDeleteById.set(asset.id, asset);
        breakdown.orphans.count += 1;
        breakdown.orphans.bytes += asset.size;
      }
    }

    if (includeStorageOrphans) {
      const store = getAssetStore();
      const knownRelPaths = new Set(assetRows.map((a) => a.relPath));
      const entries = store.listEntries ? await store.listEntries() : [];
      for (const entry of entries) {
        if (knownRelPaths.has(entry.relPath)) continue;
        storageOrphanPathsToDelete.push({
          relPath: entry.relPath,
          size: entry.size,
        });
        breakdown.orphans.count += 1;
        breakdown.orphans.bytes += entry.size;
      }
    }
  }

  const deletedAssetsList = Array.from(assetsToDeleteById.values());
  const freedBytes =
    breakdown.discarded.bytes +
    breakdown.historical.bytes +
    breakdown.orphans.bytes;

  if (!dryRun) {
    if (allTargetGenIds.size > 0) {
      await db
        .delete(generations)
        .where(inArray(generations.id, Array.from(allTargetGenIds)));
    }

    const store = getAssetStore();
    for (const asset of deletedAssetsList) {
      await store.delete(asset.relPath).catch(() => {});
    }
    if (deletedAssetsList.length > 0) {
      await db
        .delete(assets)
        .where(
          inArray(
            assets.id,
            deletedAssetsList.map((a) => a.id)
          )
        );
    }

    for (const orphan of storageOrphanPathsToDelete) {
      await store.delete(orphan.relPath).catch(() => {});
    }
  }

  // Suppress unused variable warning for shotById
  void shotById;

  return {
    dryRun,
    deletedGenerations: allTargetGenIds.size,
    deletedAssets: deletedAssetsList.length,
    deletedStorageFiles: storageOrphanPathsToDelete.length,
    freedBytes,
    breakdown,
  };
}
