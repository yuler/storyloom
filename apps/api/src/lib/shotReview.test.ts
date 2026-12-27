import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  Episode,
  GenerationView,
  QueueSnapshot,
  Shot,
} from "@storyloom/shared";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";
import { assets, episodes, generations, shots, tasks } from "../db/schema";
import { finishShotTask } from "../queue/store";
import { getAssetStore } from "./assetStore";
import { eq } from "drizzle-orm";

let tmpDirs: string[] = [];
const prevHome = process.env.STORYLOOM_HOME;

async function makeWorkspace() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "storyloom-review-test-"));
  tmpDirs.push(dir);
  process.env.STORYLOOM_HOME = dir;
  const dbCtx: DbContext = await createDb();
  const app = createApp(dbCtx.db);
  return { dir, dbCtx, app };
}

beforeEach(() => {
  tmpDirs = [];
});

afterEach(() => {
  if (prevHome === undefined) {
    delete process.env.STORYLOOM_HOME;
  } else {
    process.env.STORYLOOM_HOME = prevHome;
  }
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  tmpDirs = [];
});

describe("Shot review, soft-discard, accept-version, and filtered enqueue", () => {
  it("supports review status/note, filtered enqueue with note snapshot, accept-version, and purge-discarded", async () => {
    const { app, dbCtx } = await makeWorkspace();
    const json = { "Content-Type": "application/json" };

    const proj = (await (
      await app.request("/api/projects", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ name: "打磨测试" }),
      })
    ).json()) as { id: string; episodes: Array<{ id: string }> };
    const episodeId = proj.episodes[0].id;

    const createShot = async (name: string, prompt: string) =>
      (await (
        await app.request("/api/shots", {
          method: "POST",
          headers: json,
          body: JSON.stringify({ episodeId, name, prompt, mode: "t2v" }),
        })
      ).json()) as Shot;

    const s1 = await createShot("分镜 01", "镜头一画面");
    const s2 = await createShot("分镜 02", "镜头二画面");
    const s3 = await createShot("分镜 03", "镜头三画面");

    // Wire shot -> video nodes on canvas for s2 so activeVersionId syncing is exercised
    const ep = (await (
      await app.request(`/api/episodes/${episodeId}`)
    ).json()) as Episode;
    await app.request(`/api/episodes/${episodeId}/canvas`, {
      method: "PUT",
      headers: json,
      body: JSON.stringify({
        nodes: [
          { id: "n_s2", type: "shot", position: { x: 0, y: 0 }, data: { shotId: s2.id } },
          { id: "n_v2", type: "video", position: { x: 300, y: 0 }, data: { label: "v2" } },
        ],
        edges: [{ id: "e_s2_v2", source: "n_s2", target: "n_v2" }],
      }),
    });
    expect(ep.id).toBe(episodeId);

    // Mark s1 OK, s2 needs_rerun with note, s3 pending
    const s1Updated = (await (
      await app.request(`/api/shots/${s1.id}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ reviewStatus: "ok", reviewNote: "一遍过" }),
      })
    ).json()) as Shot;
    expect(s1Updated.reviewStatus).toBe("ok");
    expect(s1Updated.reviewUpdatedAt).toBeTruthy();

    const s2Updated = (await (
      await app.request(`/api/shots/${s2.id}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({
          reviewStatus: "needs_rerun",
          reviewNote: "手部穿帮，镜头改慢一点",
        }),
      })
    ).json()) as Shot;
    expect(s2Updated.reviewStatus).toBe("needs_rerun");
    expect(s2Updated.reviewNote).toBe("手部穿帮，镜头改慢一点");

    await app.request(`/api/shots/${s3.id}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ reviewStatus: "pending", reviewNote: "先留着看效果" }),
    });

    // Filtered enqueue: only needs_rerun
    const enqRes = (await (
      await app.request("/api/queue/enqueue", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ episodeId, filter: "needs_rerun" }),
      })
    ).json()) as { queued: Array<{ shotId: string; generationId: string }> };
    expect(enqRes.queued.map((q) => q.shotId)).toEqual([s2.id]);

    // Queue snapshot carries review note & generation note
    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.tasks).toHaveLength(1);
    expect(snap.tasks[0].shotReviewNote).toBe("手部穿帮，镜头改慢一点");
    expect(snap.tasks[0].generationNote).toBe("手部穿帮，镜头改慢一点");

    // Seed two completed video versions for s2 with real stored asset files
    const store = getAssetStore();
    await store.put("ast_old.mp4", new Uint8Array([1, 2, 3, 4]), "video/mp4");
    await store.put("ast_new.mp4", new Uint8Array([5, 6, 7, 8, 9]), "video/mp4");
    const now = new Date().toISOString();
    await dbCtx.db.insert(assets).values([
      {
        id: "ast_old",
        filename: "old.mp4",
        mimeType: "video/mp4",
        size: 4,
        relPath: "ast_old.mp4",
        createdAt: now,
      },
      {
        id: "ast_new",
        filename: "new.mp4",
        mimeType: "video/mp4",
        size: 5,
        relPath: "ast_new.mp4",
        createdAt: now,
      },
    ]);
    await dbCtx.db.insert(generations).values([
      {
        id: "gen_old",
        shotId: s2.id,
        status: "done",
        paramsSnapshotJson: JSON.stringify({ mode: "t2v", seed: 1 }),
        assetId: "ast_old",
        note: "初跑",
        completedAt: "2026-01-01T10:00:00Z",
        createdAt: "2026-01-01T09:59:00Z",
      },
      {
        id: "gen_new",
        shotId: s2.id,
        status: "done",
        paramsSnapshotJson: JSON.stringify({ mode: "t2v", seed: 2 }),
        assetId: "ast_new",
        note: "重跑修复手部",
        completedAt: "2026-01-01T10:10:00Z",
        createdAt: "2026-01-01T10:09:00Z",
      },
    ]);

    // Accept gen_new and soft-discard gen_old
    const acceptRes = (await (
      await app.request(`/api/shots/${s2.id}/accept-version`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ generationId: "gen_new", discardOthers: true }),
      })
    ).json()) as {
      shot: Shot;
      activeGenerationId: string;
      discardedCount: number;
    };
    expect(acceptRes.shot.reviewStatus).toBe("ok");
    expect(acceptRes.activeGenerationId).toBe("gen_new");
    expect(acceptRes.discardedCount).toBe(1);

    // Canvas activeVersionId updated to gen_new
    const epAfterAccept = await dbCtx.db.query.episodes.findFirst({
      where: eq(episodes.id, episodeId),
    });
    expect(epAfterAccept?.canvasJson).toContain('"activeVersionId":"gen_new"');

    // Generations list reflects discardedAt and assetSize
    const gens = (await (
      await app.request(`/api/generations?episodeId=${episodeId}`)
    ).json()) as GenerationView[];
    const oldGen = gens.find((g) => g.id === "gen_old")!;
    const newGen = gens.find((g) => g.id === "gen_new")!;
    expect(oldGen.discardedAt).toBeTruthy();
    expect(oldGen.assetSize).toBe(4);
    expect(newGen.discardedAt).toBeNull();

    // Restore then re-discard via PATCH /api/generations/:id
    await app.request("/api/generations/gen_old", {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ discarded: false, note: "再留一会" }),
    });
    const restoredList = (await (
      await app.request(`/api/generations?episodeId=${episodeId}`)
    ).json()) as GenerationView[];
    expect(restoredList.find((g) => g.id === "gen_old")?.discardedAt).toBeNull();
    expect(restoredList.find((g) => g.id === "gen_old")?.note).toBe("再留一会");

    await app.request("/api/generations/gen_old", {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ discarded: true }),
    });

    // Purge discarded deletes gen_old and removes ast_old.mp4
    const purgeRes = (await (
      await app.request("/api/generations/purge-discarded", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ episodeId }),
      })
    ).json()) as { deletedCount: number; freedBytes: number };
    expect(purgeRes.deletedCount).toBe(1);
    expect(purgeRes.freedBytes).toBe(4);
    expect(await store.exists("ast_old.mp4")).toBe(false);
    expect(await store.exists("ast_new.mp4")).toBe(true);

    // Export + import bundle preserves reviewStatus & reviewNote
    const bundleRes = await app.request(`/api/episodes/${episodeId}/bundle`);
    expect(bundleRes.status).toBe(200);
    const zipBuf = new Uint8Array(await bundleRes.arrayBuffer());
    const form = new FormData();
    form.append("file", new File([zipBuf], "ep.zip", { type: "application/zip" }));
    const impRes = await app.request(
      `/api/projects/${proj.id}/episodes/import-bundle`,
      { method: "POST", body: form }
    );
    expect(impRes.status).toBe(201);
    const impData = (await impRes.json()) as { episode: { shots: Shot[] } };
    const impS2 = impData.episode.shots.find((s) => s.name === "分镜 02")!;
    expect(impS2.reviewStatus).toBe("ok");
    expect(impS2.reviewNote).toBe("手部穿帮，镜头改慢一点");
    const impS3 = impData.episode.shots.find((s) => s.name === "分镜 03")!;
    expect(impS3.reviewStatus).toBe("pending");
  });

  it("resets needs_rerun to unreviewed on finishShotTask while preserving reviewNote and leaving ok/pending unchanged", async () => {
    const { app, dbCtx, dir } = await makeWorkspace();
    const json = { "Content-Type": "application/json" };

    const proj = (await (
      await app.request("/api/projects", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ name: "重跑状态流转测试" }),
      })
    ).json()) as { id: string; episodes: Array<{ id: string }> };
    const episodeId = proj.episodes[0].id;

    const createShot = async (name: string) =>
      (await (
        await app.request("/api/shots", {
          method: "POST",
          headers: json,
          body: JSON.stringify({ episodeId, name, prompt: "画面描述", mode: "t2v" }),
        })
      ).json()) as Shot;

    const sRerun = await createShot("待重跑镜头");
    const sOk = await createShot("已OK镜头");
    const sPending = await createShot("待定镜头");

    const patchStatus = async (
      shotId: string,
      reviewStatus: Shot["reviewStatus"],
      reviewNote: string
    ) =>
      (await (
        await app.request(`/api/shots/${shotId}`, {
          method: "PATCH",
          headers: json,
          body: JSON.stringify({ reviewStatus, reviewNote }),
        })
      ).json()) as Shot;

    const rerunBefore = await patchStatus(sRerun.id, "needs_rerun", "动作僵硬");
    await patchStatus(sOk.id, "ok", "已通过");
    await patchStatus(sPending.id, "pending", "再看看");

    const enq = (await (
      await app.request("/api/queue/enqueue", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ shotIds: [sRerun.id, sOk.id, sPending.id] }),
      })
    ).json()) as {
      queued: Array<{ shotId: string; generationId: string; taskId: string }>;
    };
    expect(enq.queued).toHaveLength(3);

    for (const item of enq.queued) {
      const taskRow = (await dbCtx.db.query.tasks.findFirst({
        where: eq(tasks.id, item.taskId),
      }))!;
      const genRow = (await dbCtx.db.query.generations.findFirst({
        where: eq(generations.id, item.generationId),
      }))!;
      const clipPath = path.join(dir, `${item.generationId}.mp4`);
      writeFileSync(clipPath, new Uint8Array([0, 1, 2, 3]));
      await finishShotTask(
        dbCtx.db,
        { task: taskRow, generation: genRow, params: { shotName: item.shotId } },
        clipPath
      );
    }

    const rerunAfter = (await dbCtx.db.query.shots.findFirst({
      where: eq(shots.id, sRerun.id),
    }))!;
    const okAfter = (await dbCtx.db.query.shots.findFirst({
      where: eq(shots.id, sOk.id),
    }))!;
    const pendingAfter = (await dbCtx.db.query.shots.findFirst({
      where: eq(shots.id, sPending.id),
    }))!;

    expect(rerunAfter.reviewStatus).toBe("unreviewed");
    expect(rerunAfter.reviewNote).toBe("动作僵硬");
    expect(rerunAfter.reviewUpdatedAt).toBe(rerunBefore.reviewUpdatedAt ?? null);
    expect(okAfter.reviewStatus).toBe("ok");
    expect(pendingAfter.reviewStatus).toBe("pending");
  });
});
