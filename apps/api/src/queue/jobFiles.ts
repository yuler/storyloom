import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  buildJob,
  type GenerationParams,
  type Job,
  type JobItem,
} from "@storyloom/shared";
import { inArray } from "drizzle-orm";
import type { AppDb } from "../db";
import { assets } from "../db/schema";
import { getAssetStore } from "../lib/assetStore";

/**
 * Create `<runDir>/refs/*` (copies of the referenced assets) and `job.json`.
 * The directory is a self-contained job that the colab CLI can also run.
 */
export async function writeRunFiles(
  db: AppDb,
  runDir: string,
  job: { session: string; gpu: string },
  rows: Array<{ id: string; params: GenerationParams }>
): Promise<Job> {
  const assetIds = [
    ...new Set(
      rows.flatMap(({ params }) => [
        ...(params.refImageAssetId ? [params.refImageAssetId] : []),
        ...(params.lastFrameAssetId ? [params.lastFrameAssetId] : []),
        ...(params.middleFrames?.map((m) => m.assetId) ?? []),
        ...(params.refImageAssetIds ?? []),
      ])
    ),
  ];
  const assetRows = assetIds.length
    ? await db.select().from(assets).where(inArray(assets.id, assetIds))
    : [];
  const assetStore = getAssetStore();
  const relByAsset = new Map<string, string>();
  mkdirSync(path.join(runDir, "refs"), { recursive: true });
  for (const row of assetRows) {
    const rel = `refs/${row.id}${path.extname(row.relPath)}`;
    const localPath = await assetStore.ensureLocalFile(row.relPath);
    if (!localPath) {
      throw new Error(`参考图资源文件不存在: ${row.id}`);
    }
    copyFileSync(localPath, path.join(runDir, rel));
    relByAsset.set(row.id, rel);
  }
  const refPath = (assetId: string) => {
    const rel = relByAsset.get(assetId);
    if (!rel) throw new Error(`参考图资源不存在: ${assetId}`);
    return rel;
  };

  const items: JobItem[] = rows.map(({ id, params }) => ({
    id,
    params,
    ...(params.refImageAssetId ? { refImage: refPath(params.refImageAssetId) } : {}),
    ...(params.lastFrameAssetId ? { lastFrame: refPath(params.lastFrameAssetId) } : {}),
    ...(params.middleFrames?.length
      ? {
          middleFrames: params.middleFrames.map((m) => ({
            image: refPath(m.assetId),
            position: m.position,
          })),
        }
      : {}),
    ...(params.refImageAssetIds ? { refImages: params.refImageAssetIds.map(refPath) } : {}),
  }));
  const built = buildJob({ ...job, items });
  await Bun.write(path.join(runDir, "job.json"), JSON.stringify(built, null, 2));
  return built;
}

/** Colab GPU fallback chain: the requested GPU first, then A100 and G4 (all CC >= 8.0). */
export function gpuChain(requested: string): string {
  const chain = requested.split(",").map((g) => g.trim()).filter(Boolean);
  for (const fallback of ["A100", "G4"]) {
    if (!chain.includes(fallback)) chain.push(fallback);
  }
  return chain.join(",");
}
