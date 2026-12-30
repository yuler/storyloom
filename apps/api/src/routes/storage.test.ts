import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { StorageCleanupResult, StorageStatsResponse } from "@storyloom/shared";
import { createApp } from "../app";
import { createDb, type AppDb } from "../db";
import {
  assets,
  characterImages,
  characters,
  episodes,
  generations,
  projectAssetImages,
  projectAssets,
  projects,
  shots,
} from "../db/schema";

describe("storage analytics & cleanup API", () => {
  let tmpDir: string;
  let db: AppDb;
  let closeDb: () => void;
  let app: ReturnType<typeof createApp>;
  let prevHome: string | undefined;

  beforeEach(async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-storage-test-"));
    prevHome = process.env.STORYLOOM_HOME;
    process.env.STORYLOOM_HOME = tmpDir;
    mkdirSync(path.join(tmpDir, "assets"), { recursive: true });

    const created = await createDb(path.join(tmpDir, "db.sqlite"));
    db = created.db;
    closeDb = created.close;
    app = createApp(db);
  });

  afterEach(() => {
    closeDb?.();
    if (prevHome === undefined) {
      delete process.env.STORYLOOM_HOME;
    } else {
      process.env.STORYLOOM_HOME = prevHome;
    }
    rmSync(tmpDir, { recursive: true, force: true });
  });

  async function seedAsset(
    id: string,
    filename: string,
    size: number,
    createdAt: string,
    mimeType = "video/mp4"
  ) {
    const ext = path.extname(filename) || ".mp4";
    const relPath = `${id}${ext}`;
    writeFileSync(path.join(tmpDir, "assets", relPath), Buffer.alloc(size, 1));
    await db.insert(assets).values({
      id,
      filename,
      mimeType,
      size,
      relPath,
      createdAt,
    });
    return relPath;
  }

  test("aggregates projects, episodes, shot video versions, global characters, and orphans without double-counting", async () => {
    const now = new Date();
    const recentIso = now.toISOString();
    const oldIso = new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000).toISOString();

    await db.insert(characters).values([
      { id: "chr_1", name: "女主", createdAt: recentIso, updatedAt: recentIso },
      { id: "chr_unused", name: "闲置角色", createdAt: oldIso, updatedAt: oldIso },
    ]);

    await db.insert(projects).values([
      {
        id: "prj_1",
        name: "项目A",
        castJson: JSON.stringify([{ characterId: "chr_1" }]),
        createdAt: recentIso,
        updatedAt: recentIso,
      },
      {
        id: "prj_archived",
        name: "已归档项目",
        archivedAt: oldIso,
        createdAt: oldIso,
        updatedAt: oldIso,
      },
    ]);

    // Seed assets
    await seedAsset("ast_v_curr", "curr.mp4", 1000, recentIso);
    await seedAsset("ast_v_hist", "hist.mp4", 800, oldIso);
    await seedAsset("ast_v_disc", "disc.mp4", 600, oldIso);
    await seedAsset("ast_export", "ep1.mp4", 2000, recentIso);
    await seedAsset("ast_kf", "kf.png", 300, recentIso, "image/png");
    await seedAsset("ast_pa", "scene.png", 400, recentIso, "image/png");
    await seedAsset("ast_chr1", "c1.png", 500, recentIso, "image/png");
    await seedAsset("ast_chr_u", "cu.png", 250, oldIso, "image/png");
    await seedAsset("ast_db_orphan", "orphan.mp4", 700, oldIso);
    // Unindexed stray file on disk
    writeFileSync(path.join(tmpDir, "assets", "stray_file.mp4"), Buffer.alloc(350, 2));

    await db.insert(characterImages).values([
      { id: "ci_1", characterId: "chr_1", assetId: "ast_chr1", createdAt: recentIso },
      { id: "ci_2", characterId: "chr_unused", assetId: "ast_chr_u", createdAt: oldIso },
    ]);

    await db.insert(projectAssets).values({
      id: "pa_1",
      projectId: "prj_1",
      name: "雨夜街道",
      createdAt: recentIso,
      updatedAt: recentIso,
    });
    await db.insert(projectAssetImages).values({
      id: "pai_1",
      projectAssetId: "pa_1",
      assetId: "ast_pa",
      createdAt: recentIso,
    });

    await db.insert(episodes).values({
      id: "ep_1",
      projectId: "prj_1",
      name: "第 1 集",
      canvasJson: JSON.stringify({
        nodes: [
          { id: "n_shot", type: "shot", position: { x: 0, y: 0 }, data: { shotId: "sht_1" } },
          { id: "n_vid", type: "video", position: { x: 0, y: 0 }, data: { activeVersionId: "gen_curr" } },
          { id: "n_img", type: "image", position: { x: 0, y: 0 }, data: { assetId: "ast_kf" } },
        ],
        edges: [
          { id: "e1", source: "n_shot", target: "n_vid" },
          { id: "e2", source: "n_img", target: "n_shot" },
        ],
      }),
      lastExportJson: JSON.stringify({
        videoAssetId: "ast_export",
        url: "/api/assets/ast_export/file",
        clipCount: 1,
        createdAt: recentIso,
      }),
      createdAt: recentIso,
      updatedAt: recentIso,
    });

    await db.insert(shots).values({
      id: "sht_1",
      episodeId: "ep_1",
      name: "S01",
      sortOrder: 0,
      createdAt: recentIso,
      updatedAt: recentIso,
    });

    await db.insert(generations).values([
      {
        id: "gen_curr",
        shotId: "sht_1",
        status: "done",
        assetId: "ast_v_curr",
        completedAt: recentIso,
        createdAt: recentIso,
      },
      {
        id: "gen_hist",
        shotId: "sht_1",
        status: "done",
        assetId: "ast_v_hist",
        completedAt: oldIso,
        createdAt: oldIso,
      },
      {
        id: "gen_disc",
        shotId: "sht_1",
        status: "done",
        assetId: "ast_v_disc",
        discardedAt: recentIso,
        completedAt: oldIso,
        createdAt: oldIso,
      },
    ]);

    const res = await app.request("/api/storage/stats");
    expect(res.status).toBe(200);
    const data = (await res.json()) as StorageStatsResponse;

    expect(data.summary.currentVideoBytes).toBe(1000);
    expect(data.summary.historicalVideoBytes).toBe(800);
    expect(data.summary.discardedVideoBytes).toBe(600);
    expect(data.summary.projectAssetBytes).toBe(400);
    expect(data.summary.characterBytes).toBe(750);
    expect(data.summary.dbOrphanBytes).toBe(700);
    expect(data.summary.storageOrphanBytes).toBe(350);
    expect(data.summary.orphanBytes).toBe(1050);
    // Project A = 1000 + 800 + 600 + 2000 (export) + 300 (kf) + 400 (project asset) = 5100
    expect(data.summary.projectBytes).toBe(5100);
    expect(data.summary.totalBytes).toBe(5100 + 750 + 1050);
    expect(data.summary.reclaimableBytes).toBe(800 + 600 + 1050);

    // Character usage attribution
    const chr1 = data.characters.find((c) => c.characterId === "chr_1");
    const chrUnused = data.characters.find((c) => c.characterId === "chr_unused");
    expect(chr1?.unused).toBe(false);
    expect(chr1?.usedByProjects).toHaveLength(1);
    expect(chrUnused?.unused).toBe(true);

    // Time filter: older_30d should only match old assets
    const oldRes = await app.request("/api/storage/stats?time=older_30d");
    const oldData = (await oldRes.json()) as StorageStatsResponse;
    expect(oldData.summary.currentVideoBytes).toBe(0);
    expect(oldData.summary.historicalVideoBytes).toBe(800);
    expect(oldData.summary.discardedVideoBytes).toBe(600);
    expect(oldData.summary.dbOrphanBytes).toBe(700);

    // Dry-run cleanup should not delete files
    const dryRes = await app.request("/api/storage/cleanup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actions: ["discarded", "historical", "orphans"],
        dryRun: true,
      }),
    });
    expect(dryRes.status).toBe(200);
    const dryData = (await dryRes.json()) as StorageCleanupResult;
    expect(dryData.dryRun).toBe(true);
    expect(dryData.deletedGenerations).toBe(2);
    expect(dryData.freedBytes).toBe(800 + 600 + 700 + 350);
    expect(existsSync(path.join(tmpDir, "assets", "ast_v_hist.mp4"))).toBe(true);

    // Real cleanup should delete discarded, historical, and orphans, while keeping current video & stitched export!
    const cleanRes = await app.request("/api/storage/cleanup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actions: ["discarded", "historical", "orphans"],
        dryRun: false,
      }),
    });
    expect(cleanRes.status).toBe(200);
    const cleanData = (await cleanRes.json()) as StorageCleanupResult;
    expect(cleanData.dryRun).toBe(false);
    expect(cleanData.deletedGenerations).toBe(2);
    expect(cleanData.deletedAssets).toBe(3); // hist + disc + db_orphan
    expect(cleanData.deletedStorageFiles).toBe(1); // stray_file.mp4
    expect(cleanData.freedBytes).toBe(800 + 600 + 700 + 350);

    // Protected files MUST still exist
    expect(existsSync(path.join(tmpDir, "assets", "ast_v_curr.mp4"))).toBe(true);
    expect(existsSync(path.join(tmpDir, "assets", "ast_export.mp4"))).toBe(true);
    expect(existsSync(path.join(tmpDir, "assets", "ast_kf.png"))).toBe(true);
    expect(existsSync(path.join(tmpDir, "assets", "ast_chr1.png"))).toBe(true);
    // Deleted files MUST be gone
    expect(existsSync(path.join(tmpDir, "assets", "ast_v_hist.mp4"))).toBe(false);
    expect(existsSync(path.join(tmpDir, "assets", "ast_v_disc.mp4"))).toBe(false);
    expect(existsSync(path.join(tmpDir, "assets", "ast_db_orphan.mp4"))).toBe(false);
    expect(existsSync(path.join(tmpDir, "assets", "stray_file.mp4"))).toBe(false);
  });
});
