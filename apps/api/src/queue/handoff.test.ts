import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createDb, type DbContext } from "../db";
import { assets, episodes, generations, projects, runs, shots, tasks } from "../db/schema";
import { newId, nowIso, parseJson } from "../lib/ids";
import { enqueueShots } from "./enqueue";
import {
  blockDependentHandoffTasks,
  CHAIN_BLOCKED_ERROR,
  completeHandoffForDependentTasks,
  type ExtractLastFrameFn,
} from "./handoff";
import { claimNextQueuedTask, failShotTask, peekQueuedTasks } from "./store";

let tmpDir: string;
let ctx: DbContext;
const prevHome = process.env.STORYLOOM_HOME;

async function seedEpisodeWithShots(input: {
  shots: Array<{
    id: string;
    name: string;
    sortOrder: number;
    continueFromPrev?: boolean;
    firstFrameAssetId?: string;
    extractedFromShotId?: string;
    doneVideoAssetId?: string;
  }>;
}) {
  const now = nowIso();
  const projectId = newId("prj");
  const episodeId = newId("ep");

  await ctx.db.insert(projects).values({
    id: projectId,
    name: "Chain Test Project",
    stylePrefix: "",
    styleSuffix: "",
    defaultsJson: "{}",
    castJson: "[]",
    createdAt: now,
    updatedAt: now,
  });

  const nodes: Array<Record<string, unknown>> = [];
  const edges: Array<Record<string, unknown>> = [];

  for (const s of input.shots) {
    const shotNodeId = `node_${s.id}`;
    nodes.push({
      id: shotNodeId,
      type: "shot",
      position: { x: 0, y: 0 },
      data: { shotId: s.id },
    });

    if (s.firstFrameAssetId) {
      await ctx.db.insert(assets).values({
        id: s.firstFrameAssetId,
        filename: `${s.firstFrameAssetId}.png`,
        mimeType: "image/png",
        size: 100,
        relPath: `${s.firstFrameAssetId}.png`,
        createdAt: now,
      });
      const imgNodeId = `img_${s.id}`;
      nodes.push({
        id: imgNodeId,
        type: "image",
        position: { x: 0, y: 0 },
        data: {
          assetId: s.firstFrameAssetId,
          ...(s.extractedFromShotId
            ? { extractedFromShotId: s.extractedFromShotId }
            : {}),
        },
      });
      edges.push({
        id: `edge_${s.id}`,
        source: imgNodeId,
        target: shotNodeId,
        data: { frameRole: "first" },
      });
    }
  }

  await ctx.db.insert(episodes).values({
    id: episodeId,
    projectId,
    name: "EP01",
    sortOrder: 0,
    defaultsJson: "{}",
    canvasJson: JSON.stringify({ nodes, edges }),
    createdAt: now,
    updatedAt: now,
  });

  for (const s of input.shots) {
    await ctx.db.insert(shots).values({
      id: s.id,
      episodeId,
      sortOrder: s.sortOrder,
      name: s.name,
      imagePrompt: "",
      keyframePromptsJson: "[]",
      prompt: `${s.name} 动作描述。音效：环境音。`,
      subtitle: "",
      mode: "i2v",
      modeManual: false,
      seed: 100 + s.sortOrder,
      seedLocked: true,
      continueFromPrev: Boolean(s.continueFromPrev),
      length: 124,
      createdAt: now,
      updatedAt: now,
    });

    if (s.doneVideoAssetId) {
      await ctx.db.insert(assets).values({
        id: s.doneVideoAssetId,
        filename: `${s.doneVideoAssetId}.mp4`,
        mimeType: "video/mp4",
        size: 500,
        relPath: `${s.doneVideoAssetId}.mp4`,
        createdAt: now,
      });
      await ctx.db.insert(generations).values({
        id: newId("gen"),
        shotId: s.id,
        status: "done",
        paramsSnapshotJson: JSON.stringify({ shotName: s.name, mode: "i2v" }),
        assetId: s.doneVideoAssetId,
        completedAt: now,
        createdAt: now,
      });
    }
  }

  const runId = newId("run");
  await ctx.db.insert(runs).values({
    id: runId,
    sessionName: "test-session",
    status: "running",
    createdAt: now,
  });

  return { projectId, episodeId, runId };
}

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-handoff-"));
  process.env.STORYLOOM_HOME = tmpDir;
  ctx = await createDb();
});

beforeEach(async () => {
  await ctx.db.delete(tasks);
  await ctx.db.delete(generations);
  await ctx.db.delete(shots);
  await ctx.db.delete(episodes);
  await ctx.db.delete(projects);
  await ctx.db.delete(assets);
  await ctx.db.delete(runs);
});

afterAll(() => {
  ctx.close();
  rmSync(tmpDir, { recursive: true, force: true });
  if (prevHome === undefined) delete process.env.STORYLOOM_HOME;
  else process.env.STORYLOOM_HOME = prevHome;
});

describe("chained long-take queue handoff", () => {
  it("serializes same-batch chained shots, skips pre-upload, and injects extracted last frame on completion", async () => {
    const { episodeId, runId } = await seedEpisodeWithShots({
      shots: [
        { id: "sht_a", name: "镜 1", sortOrder: 1, firstFrameAssetId: "ast_a_first" },
        { id: "sht_b", name: "镜 2（接力）", sortOrder: 2, continueFromPrev: true },
      ],
    });

    const enqueued = await enqueueShots(ctx.db, { episodeId });
    expect(enqueued.skipped).toEqual([]);
    expect(enqueued.queued.map((q) => q.shotId)).toEqual(["sht_a", "sht_b"]);

    // peekQueuedTasks must skip chained shot B so it is never pre-uploaded before A finishes.
    const peeked = await peekQueuedTasks(ctx.db, 5);
    expect(peeked.map((p) => p.generation.shotId)).toEqual(["sht_a"]);

    // Claim A first
    const claimedA = await claimNextQueuedTask(ctx.db, runId);
    expect(claimedA?.generation.shotId).toBe("sht_a");

    // While A is still running, B must NOT be claimed
    const whileRunning = await claimNextQueuedTask(ctx.db, runId);
    expect(whileRunning).toBeNull();

    // Mark A done with a real video asset and run handoff extraction
    const now = nowIso();
    await ctx.db.insert(assets).values({
      id: "ast_a_video",
      filename: "a.mp4",
      mimeType: "video/mp4",
      size: 1000,
      relPath: "a.mp4",
      createdAt: now,
    });
    await ctx.db
      .update(generations)
      .set({ status: "done", assetId: "ast_a_video", completedAt: now })
      .where(eq(generations.id, claimedA!.generation.id));
    await ctx.db
      .update(tasks)
      .set({ status: "done", updatedAt: now })
      .where(eq(tasks.id, claimedA!.task.id));

    const fakeExtract: ExtractLastFrameFn = async () => ({
      asset: {
        id: "ast_extracted_from_a",
        filename: "last.png",
        mimeType: "image/png",
        size: 120,
        path: "last.png",
        url: "/api/assets/ast_extracted_from_a/file",
        createdAt: now,
      },
      sourceShotId: "sht_a",
      sourceGenerationId: claimedA!.generation.id,
      targetShot: null,
      createdShot: false,
    });

    const handoffs = await completeHandoffForDependentTasks(
      ctx.db,
      "sht_a",
      claimedA!.generation.id,
      fakeExtract
    );
    expect(handoffs.length).toBe(1);
    expect(handoffs[0]?.extractedAssetId).toBe("ast_extracted_from_a");

    // Now B is ready to peek and claim with the real extracted last frame!
    const peekedAfter = await peekQueuedTasks(ctx.db, 5);
    expect(peekedAfter.map((p) => p.generation.shotId)).toEqual(["sht_b"]);
    expect(peekedAfter[0]?.params.refImageAssetId).toBe("ast_extracted_from_a");
    expect(peekedAfter[0]?.params.handoffFromShotId).toBeUndefined();

    const claimedB = await claimNextQueuedTask(ctx.db, runId);
    expect(claimedB?.generation.shotId).toBe("sht_b");
    expect(claimedB?.params.refImageAssetId).toBe("ast_extracted_from_a");
  });

  it("handles out-of-order queue by skipping waiting chained shot and claiming preceding shot first", async () => {
    const { episodeId, runId } = await seedEpisodeWithShots({
      shots: [
        { id: "sht_a", name: "镜 1", sortOrder: 1, firstFrameAssetId: "ast_a_first" },
        { id: "sht_b", name: "镜 2（接力）", sortOrder: 2, continueFromPrev: true },
      ],
    });

    const enqueued = await enqueueShots(ctx.db, { episodeId });
    const taskA = enqueued.queued.find((q) => q.shotId === "sht_a")!;
    const taskB = enqueued.queued.find((q) => q.shotId === "sht_b")!;

    // Reorder so B has an earlier createdAt than A
    await ctx.db
      .update(tasks)
      .set({ createdAt: "2026-01-01T00:00:01.000Z" })
      .where(eq(tasks.id, taskB.taskId));
    await ctx.db
      .update(tasks)
      .set({ createdAt: "2026-01-01T00:00:02.000Z" })
      .where(eq(tasks.id, taskA.taskId));

    const claimed = await claimNextQueuedTask(ctx.db, runId);
    expect(claimed?.generation.shotId).toBe("sht_a");
  });

  it("cascades failure blocking across A -> B -> C when preceding shot fails", async () => {
    const { episodeId, runId } = await seedEpisodeWithShots({
      shots: [
        { id: "sht_a", name: "镜 1", sortOrder: 1, firstFrameAssetId: "ast_a_first" },
        { id: "sht_b", name: "镜 2（接力）", sortOrder: 2, continueFromPrev: true },
        { id: "sht_c", name: "镜 3（接力）", sortOrder: 3, continueFromPrev: true },
      ],
    });

    await enqueueShots(ctx.db, { episodeId });
    const claimedA = await claimNextQueuedTask(ctx.db, runId);
    expect(claimedA?.generation.shotId).toBe("sht_a");

    await failShotTask(ctx.db, claimedA!.task.id, claimedA!.generation.id, "GPU OOM");
    const blocked = await blockDependentHandoffTasks(ctx.db, "sht_a");
    expect(blocked.map((b) => b.shotId)).toEqual(["sht_b", "sht_c"]);

    const remaining = await claimNextQueuedTask(ctx.db, runId);
    expect(remaining).toBeNull();

    const allTasks = await ctx.db.select().from(tasks);
    for (const t of allTasks) {
      expect(t.status).toBe("failed");
      if (t.id !== claimedA!.task.id) {
        expect(t.error).toBe(CHAIN_BLOCKED_ERROR);
      }
    }
  });

  it("preserves manual custom first frame on standalone rerun and skips when prev shot has no video", async () => {
    // Case 1: standalone enqueue when prev shot has no video and is not in queue -> skip
    await seedEpisodeWithShots({
      shots: [
        { id: "sht_1", name: "镜 1", sortOrder: 1, firstFrameAssetId: "ast_1_first" },
        { id: "sht_2", name: "镜 2（接力）", sortOrder: 2, continueFromPrev: true },
      ],
    });
    const skippedRes = await enqueueShots(ctx.db, { shotIds: ["sht_2"] });
    expect(skippedRes.queued).toEqual([]);
    expect(skippedRes.skipped[0]?.reason).toContain("前镜尚未生成视频且不在队列中");

    // Case 2: standalone enqueue when prev shot has done video & B has manual custom first frame -> keep manual
    await seedEpisodeWithShots({
      shots: [
        {
          id: "sht_3",
          name: "镜 3",
          sortOrder: 1,
          firstFrameAssetId: "ast_3_first",
          doneVideoAssetId: "ast_3_video",
        },
        {
          id: "sht_4",
          name: "镜 4（接力手工图）",
          sortOrder: 2,
          continueFromPrev: true,
          firstFrameAssetId: "ast_4_manual",
        },
      ],
    });
    let extractCalled = false;
    const manualRes = await enqueueShots(ctx.db, {
      shotIds: ["sht_4"],
      extractLastFrameImpl: async () => {
        extractCalled = true;
        throw new Error("should not extract");
      },
    });
    expect(extractCalled).toBe(false);
    expect(manualRes.queued.length).toBe(1);
    const genRow = await ctx.db.query.generations.findFirst({
      where: eq(generations.id, manualRes.queued[0]!.generationId),
    });
    const params = parseJson<{ refImageAssetId?: string; handoffFromShotId?: string }>(
      genRow!.paramsSnapshotJson,
      {}
    );
    expect(params.refImageAssetId).toBe("ast_4_manual");
    expect(params.handoffFromShotId).toBeUndefined();
  });
});
