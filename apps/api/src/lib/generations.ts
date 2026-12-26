import { asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  assets,
  characterImages,
  generations,
  projectAssetImages,
  shots,
} from "../db/schema";
import { getAssetStore } from "./assetStore";
import { nowIso } from "./ids";
import { setCanvasActiveVersionForShot } from "./shotCanvasSync";

export async function updateGenerationReview(
  db: AppDb,
  generationId: string,
  patch: { note?: string; discarded?: boolean },
  isRendering?: (id: string) => boolean
): Promise<
  | { status: "not_found" }
  | { status: "rendering" }
  | { status: "ok"; generation: typeof generations.$inferSelect }
> {
  const existing = await db.query.generations.findFirst({
    where: eq(generations.id, generationId),
  });
  if (!existing) return { status: "not_found" };

  if (
    patch.discarded === true &&
    (existing.status === "running" || isRendering?.(generationId))
  ) {
    return { status: "rendering" };
  }

  const updates: Partial<typeof generations.$inferInsert> = {};
  if (patch.note !== undefined) {
    updates.note = patch.note;
  }
  if (patch.discarded !== undefined) {
    updates.discardedAt = patch.discarded ? nowIso() : null;
  }

  if (Object.keys(updates).length > 0) {
    await db
      .update(generations)
      .set(updates)
      .where(eq(generations.id, generationId));
  }

  if (patch.discarded === true) {
    const shot = await db.query.shots.findFirst({
      where: eq(shots.id, existing.shotId),
    });
    if (shot) {
      const remaining = await db
        .select()
        .from(generations)
        .where(eq(generations.shotId, shot.id))
        .orderBy(asc(generations.createdAt));
      const fallback =
        [...remaining]
          .reverse()
          .find((g) => !g.discardedAt && g.status === "done") ??
        [...remaining].reverse().find((g) => !g.discardedAt);
      await setCanvasActiveVersionForShot(
        db,
        shot.episodeId,
        shot.id,
        fallback?.id
      );
    }
  }

  const fresh = await db.query.generations.findFirst({
    where: eq(generations.id, generationId),
  });
  return { status: "ok", generation: fresh ?? existing };
}

export async function purgeDiscardedGenerations(
  db: AppDb,
  scope: { episodeId?: string; shotId?: string },
  isRendering?: (id: string) => boolean
): Promise<{ deletedCount: number; freedBytes: number }> {
  let shotIds: string[] | null = null;
  if (scope.shotId) {
    shotIds = [scope.shotId];
  } else if (scope.episodeId) {
    const rows = await db
      .select({ id: shots.id })
      .from(shots)
      .where(eq(shots.episodeId, scope.episodeId));
    shotIds = rows.map((r) => r.id);
    if (shotIds.length === 0) return { deletedCount: 0, freedBytes: 0 };
  }

  const candidates = await db
    .select()
    .from(generations)
    .where(isNotNull(generations.discardedAt));

  const targetRows = candidates.filter((g) => {
    if (g.status === "running" || isRendering?.(g.id)) return false;
    if (shotIds && !shotIds.includes(g.shotId)) return false;
    return true;
  });

  if (targetRows.length === 0) {
    return { deletedCount: 0, freedBytes: 0 };
  }

  const targetGenIds = targetRows.map((g) => g.id);
  const candidateAssetIds = Array.from(
    new Set(
      targetRows
        .map((g) => g.assetId)
        .filter((id): id is string => Boolean(id))
    )
  );

  await db.delete(generations).where(inArray(generations.id, targetGenIds));

  let freedBytes = 0;
  if (candidateAssetIds.length > 0) {
    const [remainingGenRefs, charImgRefs, projImgRefs, assetRows] =
      await Promise.all([
        db
          .select({ assetId: generations.assetId })
          .from(generations)
          .where(inArray(generations.assetId, candidateAssetIds)),
        db
          .select({ assetId: characterImages.assetId })
          .from(characterImages)
          .where(inArray(characterImages.assetId, candidateAssetIds)),
        db
          .select({ assetId: projectAssetImages.assetId })
          .from(projectAssetImages)
          .where(inArray(projectAssetImages.assetId, candidateAssetIds)),
        db
          .select()
          .from(assets)
          .where(inArray(assets.id, candidateAssetIds)),
      ]);

    const stillReferenced = new Set<string>([
      ...remainingGenRefs
        .map((r) => r.assetId)
        .filter((id): id is string => Boolean(id)),
      ...charImgRefs.map((r) => r.assetId),
      ...projImgRefs.map((r) => r.assetId),
    ]);

    const orphanAssets = assetRows.filter((a) => !stillReferenced.has(a.id));
    const store = getAssetStore();
    for (const asset of orphanAssets) {
      await store.delete(asset.relPath).catch(() => {});
      freedBytes += asset.size ?? 0;
    }
    if (orphanAssets.length > 0) {
      await db.delete(assets).where(
        inArray(
          assets.id,
          orphanAssets.map((a) => a.id)
        )
      );
    }
  }

  return { deletedCount: targetRows.length, freedBytes };
}
