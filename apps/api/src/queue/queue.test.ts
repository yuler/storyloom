import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDryRunBackend, createDryRunState, type DryRunState } from "@storyloom/colab";
import type { QueueSnapshot } from "@storyloom/shared";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";
import { saveUploadedFile } from "../lib/assets";
import { Scheduler } from "./scheduler";

let tmpDir: string;
let ctx: DbContext;
let app: ReturnType<typeof createApp>;
let scheduler: Scheduler;
let dryState: DryRunState;
let failShots: string[] = [];
let cuPerShot = 0.2;
const prevHome = process.env.STORYLOOM_HOME;

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-queue-"));
  process.env.STORYLOOM_HOME = tmpDir;
  ctx = await createDb();
  dryState = createDryRunState({ balance: 100 });
  scheduler = new Scheduler(ctx.db, {
    defaultBudget: 5,
    defaultIdleTimeoutMin: 30,
    idleMinuteMs: 50, // Fast idle timers in tests (1 min = 50ms)
    log: () => {},
    createBackend: ({ signal }) =>
      createDryRunBackend({
        signal,
        stepMs: 0,
        ffmpeg: false,
        state: dryState,
        failShots,
        cuPerShot,
      }),
  });
  app = createApp(ctx.db, { scheduler });
  await scheduler.recover();
  // Existing cases hold the session after render; production default is on.
  await scheduler.setAutoStopWhenDone(false);
});

afterEach(async () => {
  failShots = [];
  cuPerShot = 0.2;
  await scheduler.setAutoStopWhenDone(false);
  const snap = await scheduler.snapshot();
  if (snap.session) {
    await scheduler.stopSession().catch(() => {});
  }
  await scheduler.idle();
  scheduler.dispose();
});

afterAll(() => {
  scheduler.dispose();
  ctx.close();
  if (prevHome === undefined) delete process.env.STORYLOOM_HOME;
  else process.env.STORYLOOM_HOME = prevHome;
  rmSync(tmpDir, { recursive: true, force: true });
});

async function post<T>(url: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await app.request(url, json("POST", body ?? {}));
  return { status: res.status, data: (await res.json()) as T };
}

/** Project + episode with N i2v shots wired to image nodes (and an unwired one). */
async function seedEpisode(withImages: number, withoutImage = 0) {
  const project = (await (
    await app.request("/api/projects", json("POST", { name: "P" }))
  ).json()) as { id: string; episodes: Array<{ id: string }> };
  const episodeId = project.episodes[0].id;
  const asset = await saveUploadedFile(
    ctx.db,
    new File([new Uint8Array([1, 2, 3])], "frame.png", { type: "image/png" })
  );

  const nodes: unknown[] = [];
  const edges: unknown[] = [];
  const shotIds: string[] = [];
  for (let i = 0; i < withImages + withoutImage; i++) {
    const wired = i < withImages;
    const shot = (await (
      await app.request(
        "/api/shots",
        json("POST", {
          episodeId,
          prompt: `镜头 ${i}`,
          mode: "i2v",
        })
      )
    ).json()) as { id: string };
    shotIds.push(shot.id);
    nodes.push({
      id: `n_shot_${i}`,
      type: "shot",
      position: { x: 0, y: 0 },
      data: { shotId: shot.id },
    });
    if (wired) {
      nodes.push({
        id: `n_img_${i}`,
        type: "image",
        position: { x: 0, y: 0 },
        data: { assetId: asset.id },
      });
      edges.push({ id: `e_${i}`, source: `n_img_${i}`, target: `n_shot_${i}` });
    }
  }
  await app.request(`/api/episodes/${episodeId}/canvas`, json("PUT", { nodes, edges }));
  return { episodeId, shotIds };
}

describe("persistent session & queue", () => {
  it("creates a session, auto-renders enqueued shots, holds the session for reuse, then stops", async () => {
    const { episodeId, shotIds } = await seedEpisode(2, 1);

    // Enqueue before session exists: stays queued.
    const enq = await post<{
      queued: unknown[];
      skipped: Array<{ shotId: string; reason: string }>;
    }>("/api/queue/enqueue", { episodeId });
    expect(enq.data.queued).toHaveLength(2);
    expect(enq.data.skipped).toEqual([
      expect.objectContaining({ shotId: shotIds[2], reason: expect.stringContaining("首帧图") }),
    ]);

    // Duplicate enqueue while queued is deduplicated.
    const again = await post<{ queued: unknown[] }>("/api/queue/enqueue", {
      shotIds: [shotIds[0]],
    });
    expect(again.data.queued).toHaveLength(0);

    // Create session: allocates, pre-warms, and immediately renders queued tasks.
    const created = await post<{ id: string }>("/api/queue/session", {
      gpu: "L4,A100",
      budget: 5,
    });
    expect(created.status).toBe(202);
    expect((await post("/api/queue/session")).status).toBe(409);

    await scheduler.idle();

    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session?.status).toBe("ready");
    expect(snap.session?.gpu).toBe("L4");
    expect(snap.session?.idleDeadlineAt).not.toBeNull();
    expect(snap.running).toBe(false);
    expect(snap.tasks.map((t) => t.status)).toEqual(["done", "done"]);
    expect(snap.balance).toBeCloseTo(99.6, 4);

    // Videos written back and playable.
    const gens = (await (
      await app.request(`/api/generations?episodeId=${episodeId}`)
    ).json()) as Array<{ status: string; assetUrl: string | null }>;
    expect(gens).toHaveLength(2);
    for (const g of gens) {
      expect(g.status).toBe("done");
      const file = await app.request(g.assetUrl!);
      expect(file.status).toBe(200);
      expect(file.headers.get("content-type")).toBe("video/mp4");
    }
    expect(readdirSync(path.join(tmpDir, "assets")).filter((f) => f.endsWith(".mp4"))).toHaveLength(2);

    // Enqueue another shot on the SAME held session: renders immediately without recreating session!
    const secondEnq = await post<{ queued: unknown[] }>("/api/queue/enqueue", {
      shotIds: [shotIds[0]],
    });
    expect(secondEnq.data.queued).toHaveLength(1);
    await scheduler.idle();

    const snap2 = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap2.session?.runId).toBe(snap.session?.runId);
    expect(snap2.session?.status).toBe("ready");
    expect(snap2.tasks.filter((t) => t.status === "done")).toHaveLength(3);

    // Manually stop session.
    const stopped = await post("/api/queue/session/stop");
    expect(stopped.status).toBe(200);
    const snap3 = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap3.session).toBeNull();
    expect(dryState.sessions.size).toBe(0);
  });

  it("marks a failing shot failed without losing the others or killing the session", async () => {
    const { shotIds } = await seedEpisode(2);
    await post("/api/queue/session", { gpu: "L4" });
    await scheduler.idle();

    const enq = await post<{ queued: Array<{ generationId: string }> }>(
      "/api/queue/enqueue",
      { shotIds }
    );
    // Note: onTasksEnqueued fires immediately, so test failure by queueing before creating session.
    await scheduler.idle();
    await post("/api/queue/session/stop");

    const ep2 = await seedEpisode(2);
    const enq2 = await post<{ queued: Array<{ generationId: string }> }>(
      "/api/queue/enqueue",
      { shotIds: ep2.shotIds }
    );
    failShots = [enq2.data.queued[0].generationId];
    await post("/api/queue/session", { gpu: "L4" });
    await scheduler.idle();

    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session?.status).toBe("ready");
    expect(snap.tasks.map((t) => t.status)).toEqual(["failed", "done"]);
    expect(enq.data.queued).toHaveLength(2);
  });

  it("auto-stops the session after idle timeout and adds remaining time on extend", async () => {
    await post("/api/queue/session", { gpu: "L4", idleTimeoutMin: 1 });
    await scheduler.idle();

    const snapBefore = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snapBefore.session?.status).toBe("ready");
    const deadlineBefore = Date.parse(snapBefore.session!.idleDeadlineAt!);

    // Add 3 minutes (+150ms in tests) on top of the remaining ~50ms countdown.
    const ext = await post<{ ok: boolean; idleDeadlineAt: string }>("/api/queue/session/extend", {
      minutes: 3,
    });
    expect(ext.status).toBe(200);
    expect(Date.parse(ext.data.idleDeadlineAt)).toBeGreaterThanOrEqual(deadlineBefore + 140);

    // Original 50ms window passes: session must still be alive thanks to additive extend.
    await new Promise((r) => setTimeout(r, 90));
    const snapMid = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snapMid.session?.status).toBe("ready");
    expect(snapMid.session?.idleTimeoutMin).toBe(1);

    // Wait for the extended deadline to expire and auto-stop.
    await new Promise((r) => setTimeout(r, 170));
    await scheduler.idle();

    const snapAfter = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snapAfter.session).toBeNull();
    expect(dryState.sessions.size).toBe(0);
  });

  it("auto-stops session when all tasks finish if autoStopWhenDone is enabled, and keeps the preference", async () => {
    const { shotIds } = await seedEpisode(2);
    await post("/api/queue/enqueue", { shotIds });

    // Pre-enable auto-stop before creating the session.
    const toggle = await post<{ ok: boolean; autoStopWhenDone: boolean }>(
      "/api/queue/session/auto-stop",
      { enabled: true }
    );
    expect(toggle.status).toBe(200);
    expect(toggle.data.autoStopWhenDone).toBe(true);

    await post("/api/queue/session", { gpu: "L4" });
    await scheduler.idle();

    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session).toBeNull();
    expect(snap.autoStopWhenDone).toBe(true);
    expect(snap.tasks.filter((t) => t.status === "done")).toHaveLength(2);
    expect(dryState.sessions.size).toBe(0);
  });

  it("auto-stops even when a shot fails, does not stop immediately when toggled idle, and respects manual stop", async () => {
    // 1. Toggling auto-stop while ready + empty queue does NOT stop immediately.
    await post("/api/queue/session", { gpu: "L4" });
    await scheduler.idle();
    await post("/api/queue/session/auto-stop", { enabled: true });
    const snapIdle = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snapIdle.session?.status).toBe("ready");
    expect(snapIdle.autoStopWhenDone).toBe(true);

    // 2. Next batch with a failing shot still auto-stops once queue empties.
    const ep1 = await seedEpisode(2);
    const enq1 = await post<{ queued: Array<{ generationId: string }> }>(
      "/api/queue/enqueue",
      { shotIds: ep1.shotIds }
    );
    failShots = [enq1.data.queued[0].generationId];
    await scheduler.idle();

    const snapAfterFail = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snapAfterFail.session).toBeNull();
    expect(snapAfterFail.autoStopWhenDone).toBe(true);
    expect(snapAfterFail.tasks.filter((t) => t.status === "failed").length).toBeGreaterThanOrEqual(1);

    // 3. Session started with --auto-stop does NOT stop if a new task is enqueued mid-render;
    //    it finishes all tasks and only then stops.
    const ep2 = await seedEpisode(2);
    await post("/api/queue/enqueue", { shotIds: [ep2.shotIds[0]] });
    await post("/api/queue/session", { gpu: "L4", autoStopWhenDone: true });
    // Enqueue second shot while session is creating/rendering.
    await post("/api/queue/enqueue", { shotIds: [ep2.shotIds[1]] });
    await scheduler.idle();

    const snapMid = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snapMid.session).toBeNull();
    expect(snapMid.autoStopWhenDone).toBe(true);
    expect(snapMid.tasks.filter((t) => t.status === "queued")).toHaveLength(0);
  });

  it("auto-stops the session and requeues remaining shots when session CU budget is exceeded", async () => {
    const { shotIds } = await seedEpisode(3);
    cuPerShot = 1;
    await post("/api/queue/enqueue", { shotIds });
    await post("/api/queue/session", { gpu: "L4", budget: 1.5 });
    await scheduler.idle();

    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session).toBeNull();
    expect(snap.tasks.filter((t) => t.status === "done")).toHaveLength(2);
    expect(snap.tasks.filter((t) => t.status === "queued")).toHaveLength(1);
    // Clean up remaining queued task for subsequent tests.
    for (const t of snap.tasks.filter((x) => x.status === "queued")) {
      await app.request(`/api/queue/tasks/${t.id}`, { method: "DELETE" });
    }
  });

  it("syncColab adopts storyloom-* sessions and exposes/stops external sessions", async () => {
    dryState.sessions.set("storyloom-adopted", {
      name: "storyloom-adopted",
      endpoint: "m-s-1",
      gpu: "A100",
      shape: "STANDARD",
      variant: "GPU",
      stoppable: true,
    });
    dryState.sessions.set("manual-notebook", {
      name: "manual-notebook",
      endpoint: "m-s-2",
      gpu: "L4",
      shape: "STANDARD",
      variant: "GPU",
      stoppable: true,
    });

    const syncRes = await post("/api/queue/sync");
    expect(syncRes.status).toBe(200);

    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session?.name).toBe("storyloom-adopted");
    expect(snap.session?.adopted).toBe(true);
    expect(snap.session?.gpu).toBe("A100");
    expect(snap.externalSessions).toHaveLength(1);
    expect(snap.externalSessions[0].name).toBe("manual-notebook");

    // Stop external session.
    const stopExt = await post("/api/queue/sessions/manual-notebook/stop");
    expect(stopExt.status).toBe(200);
    const snap2 = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap2.externalSessions).toHaveLength(0);
  });

  it("syncColab resumes queued tasks right after adopting a session (API restart)", async () => {
    const { shotIds } = await seedEpisode(1);
    await post("/api/queue/enqueue", { shotIds });
    dryState.sessions.set("storyloom-resume", {
      name: "storyloom-resume",
      endpoint: "m-s-9",
      gpu: "L4",
      shape: "STANDARD",
      variant: "GPU",
      stoppable: true,
    });

    await post("/api/queue/sync");
    await scheduler.idle();

    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session?.name).toBe("storyloom-resume");
    expect(snap.tasks.filter((t) => t.status === "done")).toHaveLength(1);
    expect(snap.tasks.filter((t) => t.status === "queued")).toHaveLength(0);
  });

  it("syncColab registers and adopts anonymous [?] GPU assignments", async () => {
    dryState.sessions.set("?", {
      name: "?",
      endpoint: "gpu-l4-s-ut-ass1a1-jsuo8csgn774",
      gpu: "L4",
      shape: "Standard",
      variant: "GPU",
      stoppable: false,
    });

    const syncRes = await post("/api/queue/sync");
    expect(syncRes.status).toBe(200);

    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session?.name).toBe("storyloom-uo8csgn774");
    expect(snap.session?.adopted).toBe(true);
    expect(snap.session?.status).toBe("ready");
    expect(snap.session?.gpu).toBe("L4");
    expect(snap.session?.shape).toBe("Standard");
    expect(snap.session?.variant).toBe("GPU");
    expect(snap.session?.endpoint).toBe("gpu-l4-s-ut-ass1a1-jsuo8csgn774");
    expect(snap.externalSessions).toHaveLength(0);
    expect(dryState.sessions.has("storyloom-uo8csgn774")).toBe(true);
  });

  it("returns 409 when starting without a session or stopping when idle", async () => {
    expect((await post("/api/queue/start")).status).toBe(409);
    expect((await post("/api/queue/stop")).status).toBe(409);
    expect((await post("/api/queue/session/stop")).status).toBe(409);
  });

  it("recover() requeues tasks left running by a crash", async () => {
    const { shotIds } = await seedEpisode(1);
    await post("/api/queue/enqueue", { shotIds });
    ctx.sqlite!.exec("UPDATE tasks SET status='running' WHERE status='queued'");
    await scheduler.recover();
    const snap = await scheduler.snapshot();
    expect(snap.tasks.some((t) => t.status === "queued")).toBe(true);
  });

  it("defaults the session CU budget to 20 and idle timeout to 10 minutes", () => {
    const fallback = new Scheduler(ctx.db, {
      createBackend: ({ signal }) =>
        createDryRunBackend({
          signal,
          stepMs: 0,
          ffmpeg: false,
          state: dryState,
        }),
    });
    expect(fallback.defaultBudget).toBe(20);
    expect(fallback.defaultIdleTimeoutMin).toBe(10);
    fallback.dispose();
  });

  it("auto-rolls seed on re-enqueue when current seed was already used, but keeps fresh manual seeds", async () => {
    const { episodeId, shotIds } = await seedEpisode(1);
    const shotId = shotIds[0];

    const listSeeds = async () => {
      const gens = (await (
        await app.request(`/api/generations?episodeId=${episodeId}`)
      ).json()) as Array<{ shotId: string; seed: number }>;
      return gens.filter((g) => g.shotId === shotId).map((g) => g.seed);
    };

    await app.request(`/api/shots/${shotId}`, json("PATCH", { seed: 12345 }));

    // First enqueue keeps the initial unused seed.
    await post("/api/queue/enqueue", { shotIds: [shotId] });
    expect(await listSeeds()).toEqual([12345]);
    ctx.sqlite!.exec("UPDATE tasks SET status='done'");

    // Second enqueue with same seed auto-rolls a new seed and persists it to shots.seed.
    await post("/api/queue/enqueue", { shotIds: [shotId] });
    const afterSecond = await listSeeds();
    expect(afterSecond).toHaveLength(2);
    const secondSeed = afterSecond.find((s) => s !== 12345);
    expect(secondSeed).toBeDefined();
    const epData = (await (
      await app.request(`/api/episodes/${episodeId}`)
    ).json()) as { shots: Array<{ id: string; seed: number }> };
    expect(epData.shots.find((s) => s.id === shotId)?.seed).toBe(secondSeed);
    ctx.sqlite!.exec("UPDATE tasks SET status='done'");

    // Manually choosing a fresh unused seed is respected on the next enqueue.
    await app.request(`/api/shots/${shotId}`, json("PATCH", { seed: 67890 }));
    await post("/api/queue/enqueue", { shotIds: [shotId] });
    const afterThird = await listSeeds();
    expect(afterThird).toContain(67890);
    ctx.sqlite!.exec("UPDATE tasks SET status='done'");

    // Locking the seed preserves it even when it was already used in a prior generation.
    await app.request(`/api/shots/${shotId}`, json("PATCH", { seedLocked: true }));
    await post("/api/queue/enqueue", { shotIds: [shotId] });
    const afterFourth = await listSeeds();
    expect(afterFourth.filter((s) => s === 67890)).toHaveLength(2);
  });

  it("reorders queued tasks and renders them in the new order", async () => {
    const { shotIds } = await seedEpisode(3);
    const enq = await post<{ queued: Array<{ taskId: string }> }>("/api/queue/enqueue", {
      shotIds,
    });
    const ids = enq.data.queued.map((q) => q.taskId);
    const reversed = [...ids].reverse();

    expect((await post("/api/queue/tasks/reorder", { taskIds: reversed })).status).toBe(200);
    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.tasks.filter((t) => ids.includes(t.id)).map((t) => t.id)).toEqual(reversed);

    for (const id of ids) await app.request(`/api/queue/tasks/${id}`, json("DELETE"));
  });

  it("adds CU budget to the active session and rejects it without one", async () => {
    expect((await post("/api/queue/session/budget", { add: 5 })).status).toBe(409);
    await post("/api/queue/session", { gpu: "L4", budget: 5 });
    await scheduler.idle();
    const added = await post<{ budget: number }>("/api/queue/session/budget", { add: 5 });
    expect(added.data.budget).toBe(10);
    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.session?.budget).toBe(10);
    await post("/api/queue/session/stop");
  });

  // Keep last: clearing finished tasks hides earlier tests' done tasks from the snapshot.
  it("removes waiting tasks and hides finished ones without deleting generations", async () => {
    const { shotIds } = await seedEpisode(3);
    const enq = await post<{ queued: Array<{ taskId: string; generationId: string }> }>(
      "/api/queue/enqueue",
      { shotIds }
    );
    const [waiting, finished, queued] = enq.data.queued;
    ctx.sqlite!.query("update tasks set status='running' where id=?").run(waiting.taskId);
    ctx.sqlite!.query("update tasks set status='done' where id=?").run(finished.taskId);
    ctx.sqlite!.query("update generations set status='done' where id=?").run(finished.generationId);

    // A claimed-but-not-current task can be removed (its generation goes with it).
    expect((await app.request(`/api/queue/tasks/${waiting.taskId}`, json("DELETE"))).status).toBe(200);
    // A finished one cannot be removed this way.
    expect((await app.request(`/api/queue/tasks/${finished.taskId}`, json("DELETE"))).status).toBe(409);

    const clear = await post<{ cleared: number }>("/api/queue/tasks/clear-finished");
    expect(clear.data.cleared).toBeGreaterThanOrEqual(1);
    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    const ids = snap.tasks.map((t) => t.id);
    expect(ids).toContain(queued.taskId);
    expect(ids).not.toContain(waiting.taskId);
    expect(ids).not.toContain(finished.taskId);
    // The finished generation (and its history row) is still there.
    const gen = ctx.sqlite!
      .query("select count(*) as n from generations where id=?")
      .get(finished.generationId) as { n: number };
    expect(gen.n).toBe(1);
    await app.request(`/api/queue/tasks/${queued.taskId}`, json("DELETE"));
  });

  it("deletes done and failed generations and retries failed tasks", async () => {
    const { episodeId, shotIds } = await seedEpisode(2);
    const enq = await post<{ queued: Array<{ taskId: string; generationId: string; shotId: string }> }>(
      "/api/queue/enqueue",
      { shotIds }
    );
    const [doneItem, failedItem] = enq.data.queued;
    ctx.sqlite!.query("update tasks set status='done' where id=?").run(doneItem.taskId);
    ctx.sqlite!.query("update generations set status='done' where id=?").run(doneItem.generationId);
    ctx.sqlite!.query("update tasks set status='failed', error='boom' where id=?").run(failedItem.taskId);
    ctx.sqlite!.query("update generations set status='failed', error='boom' where id=?").run(failedItem.generationId);

    // Retry the failed task: old failed task is dismissed, new queued task is created for the same shot.
    const retried = await post<{ queued: Array<{ taskId: string; generationId: string; shotId: string }> }>(
      `/api/queue/tasks/${failedItem.taskId}/retry`
    );
    expect(retried.status).toBe(200);
    expect(retried.data.queued).toHaveLength(1);
    expect(retried.data.queued[0].shotId).toBe(failedItem.shotId);
    const snapAfterRetry = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    const taskIds = snapAfterRetry.tasks.map((t) => t.id);
    expect(taskIds).not.toContain(failedItem.taskId);
    expect(taskIds).toContain(retried.data.queued[0].taskId);

    // Delete both the done generation and the failed generation via DELETE /api/generations/:id.
    expect((await app.request(`/api/generations/${doneItem.generationId}`, json("DELETE"))).status).toBe(200);
    expect((await app.request(`/api/generations/${failedItem.generationId}`, json("DELETE"))).status).toBe(200);
    expect((await app.request(`/api/generations/gen_missing`, json("DELETE"))).status).toBe(404);

    const remaining = (await (
      await app.request(`/api/generations?episodeId=${episodeId}`)
    ).json()) as Array<{ id: string }>;
    expect(remaining.map((g) => g.id)).toEqual([retried.data.queued[0].generationId]);

    await app.request(`/api/queue/tasks/${retried.data.queued[0].taskId}`, json("DELETE"));
  });

  it("pushes recovered GPU details immediately over SSE while setup is still running", async () => {
    let releaseSetup!: () => void;
    const setupGate = new Promise<void>((resolve) => {
      releaseSetup = resolve;
    });
    const recoveredInfo = {
      name: "?",
      endpoint: "gpu-a100-s-reused",
      gpu: "A100",
      shape: "High-RAM",
      variant: "GPU",
      stoppable: false,
    };
    const localDry = createDryRunState({ balance: 300 });
    const localScheduler = new Scheduler(ctx.db, {
      defaultBudget: 10,
      defaultIdleTimeoutMin: 30,
      idleMinuteMs: 50,
      log: () => {},
      createBackend: ({ signal }) => {
        const base = createDryRunBackend({
          signal,
          stepMs: 0,
          ffmpeg: false,
          state: localDry,
        });
        return {
          ...base,
          async allocate(session, gpu) {
            await base.allocate(session, gpu);
            return { recovered: true, sessionInfo: recoveredInfo };
          },
          async phase(session, action, shotId) {
            if (action === "setup") await setupGate;
            await base.phase(session, action, shotId);
          },
        };
      },
    });

    const snapshots: QueueSnapshot[] = [];
    const unsubscribe = localScheduler.subscribe((s) => snapshots.push(s));
    try {
      await localScheduler.createSession({ gpu: "A100" });

      // Wait until the live snapshot reflects the recovered GPU before setup completes.
      let allocatedSnap: QueueSnapshot | undefined;
      for (let i = 0; i < 40; i++) {
        allocatedSnap = snapshots.find(
          (s) => s.session?.status === "creating" && s.session.alloc?.state === "allocated"
        );
        if (allocatedSnap) break;
        await Bun.sleep(10);
      }

      expect(allocatedSnap?.session).toMatchObject({
        status: "creating",
        gpu: "A100",
        shape: "High-RAM",
        variant: "GPU",
        endpoint: "gpu-a100-s-reused",
        alloc: {
          gpu: "A100",
          state: "allocated",
          recovered: true,
        },
      });

      releaseSetup();
      await localScheduler.idle();
      const readySnap = await localScheduler.snapshot();
      expect(readySnap.session?.status).toBe("ready");
      await localScheduler.stopSession();
    } finally {
      unsubscribe();
      localScheduler.dispose();
    }
  });

  it("syncColab exposes syncing state, coalesces concurrent calls, and resets on error", async () => {
    let releaseList!: () => void;
    let listGate = new Promise<void>((resolve) => {
      releaseList = resolve;
    });
    let listCalls = 0;
    let shouldFail = false;
    const localDry = createDryRunState({ balance: 150 });
    const localScheduler = new Scheduler(ctx.db, {
      defaultBudget: 10,
      defaultIdleTimeoutMin: 30,
      idleMinuteMs: 50,
      log: () => {},
      createBackend: ({ signal }) => {
        const base = createDryRunBackend({
          signal,
          stepMs: 0,
          ffmpeg: false,
          state: localDry,
        });
        return {
          ...base,
          async listSessions() {
            listCalls += 1;
            await listGate;
            if (shouldFail) throw new Error("colab auth expired");
            return base.listSessions();
          },
        };
      },
    });

    try {
      const p1 = localScheduler.syncColab();
      const p2 = localScheduler.syncColab();
      const midSnap = await localScheduler.snapshot();
      expect(midSnap.syncing).toBe(true);
      expect(listCalls).toBe(1);

      releaseList();
      await Promise.all([p1, p2]);
      const doneSnap = await localScheduler.snapshot();
      expect(doneSnap.syncing).toBe(false);
      expect(doneSnap.colabError).toBeNull();

      shouldFail = true;
      listGate = Promise.resolve();
      await expect(localScheduler.syncColab()).rejects.toThrow("colab auth expired");
      const errSnap = await localScheduler.snapshot();
      expect(errSnap.syncing).toBe(false);
      expect(errSnap.colabError).toContain("colab auth expired");
    } finally {
      localScheduler.dispose();
    }
  });

  it("adopted session runs uploadWorker + setup once before first render only", async () => {
    let uploadCalls = 0;
    let setupCalls = 0;
    const localDry = createDryRunState({ balance: 200 });
    localDry.sessions.set("storyloom-adopt-setup", {
      name: "storyloom-adopt-setup",
      endpoint: "gpu-l4-s-adopt-setup",
      gpu: "L4",
      shape: "Standard",
      variant: "GPU",
      stoppable: true,
    });
    const localScheduler = new Scheduler(ctx.db, {
      defaultBudget: 10,
      defaultIdleTimeoutMin: 30,
      idleMinuteMs: 50,
      log: () => {},
      createBackend: ({ signal }) => {
        const base = createDryRunBackend({
          signal,
          stepMs: 0,
          ffmpeg: false,
          state: localDry,
        });
        return {
          ...base,
          async uploadWorker(session) {
            uploadCalls += 1;
            await base.uploadWorker(session);
          },
          async phase(session, action, shotId) {
            if (action === "setup") setupCalls += 1;
            await base.phase(session, action, shotId);
          },
        };
      },
    });
    await localScheduler.recover();

    try {
      await localScheduler.syncColab();
      const adoptedSnap = await localScheduler.snapshot();
      expect(adoptedSnap.session?.adopted).toBe(true);
      expect(adoptedSnap.session?.status).toBe("ready");
      expect(uploadCalls).toBe(0);
      expect(setupCalls).toBe(0);

      const { shotIds } = await seedEpisode(2);
      await post("/api/queue/enqueue", { shotIds: [shotIds[0]] });
      localScheduler.onTasksEnqueued();
      await localScheduler.idle();
      expect(uploadCalls).toBe(1);
      expect(setupCalls).toBe(1);

      await post("/api/queue/enqueue", { shotIds: [shotIds[1]] });
      localScheduler.onTasksEnqueued();
      await localScheduler.idle();
      expect(uploadCalls).toBe(1);
      expect(setupCalls).toBe(1);

      await localScheduler.stopSession();
    } finally {
      localScheduler.dispose();
    }
  });

  it("executes a newly enqueued task promoted mid-render immediately after the current shot", async () => {
    const { shotIds } = await seedEpisode(4);
    const localDry = createDryRunState({ balance: 100 });
    const renderOrder: string[] = [];
    let releaseFirstShot!: () => void;
    const firstShotGate = new Promise<void>((resolve) => {
      releaseFirstShot = resolve;
    });
    let firstShotStarted!: () => void;
    const waitFirstShotStarted = new Promise<void>((resolve) => {
      firstShotStarted = resolve;
    });

    const localScheduler = new Scheduler(ctx.db, {
      defaultBudget: 10,
      defaultIdleTimeoutMin: 30,
      idleMinuteMs: 50,
      log: () => {},
      createBackend: ({ signal }) => {
        const base = createDryRunBackend({
          signal,
          stepMs: 0,
          ffmpeg: false,
          state: localDry,
        });
        return {
          ...base,
          async phase(session, action, shotId, opts) {
            if (action === "render" && shotId) {
              renderOrder.push(shotId);
              if (renderOrder.length === 1) {
                firstShotStarted();
                await firstShotGate;
              }
            }
            await base.phase(session, action, shotId, opts);
          },
        };
      },
    });
    await localScheduler.recover();
    const localApp = createApp(ctx.db, { scheduler: localScheduler });
    const localPost = async <T>(url: string, body?: unknown) => {
      const res = await localApp.request(url, json("POST", body ?? {}));
      return { status: res.status, data: (await res.json()) as T };
    };

    try {
      // Enqueue first 3 shots and start rendering.
      const enq1 = await localPost<{
        queued: Array<{ taskId: string; generationId: string }>;
      }>("/api/queue/enqueue", { shotIds: shotIds.slice(0, 3) });
      const [t1, t2, t3] = enq1.data.queued;

      await localPost("/api/queue/session", { gpu: "L4" });
      await waitFirstShotStarted;

      // Only the 1 active shot is `running`; unstarted shots stay `queued`.
      const midSnap = (await (await localApp.request("/api/queue")).json()) as QueueSnapshot;
      expect(midSnap.tasks.find((t) => t.id === t1.taskId)?.status).toBe("running");
      expect(midSnap.tasks.find((t) => t.id === t2.taskId)?.status).toBe("queued");
      expect(midSnap.tasks.find((t) => t.id === t3.taskId)?.status).toBe("queued");

      // Enqueue shot 4 mid-render and promote it to the front!
      const enq2 = await localPost<{
        queued: Array<{ taskId: string; generationId: string }>;
      }>("/api/queue/enqueue", { shotIds: [shotIds[3]] });
      const [t4] = enq2.data.queued;

      const reordered = await localPost("/api/queue/tasks/reorder", {
        taskIds: [t4.taskId, t3.taskId, t2.taskId],
      });
      expect(reordered.status).toBe(200);

      // Let shot 1 finish and wait for the rest to complete.
      releaseFirstShot();
      await localScheduler.idle();

      expect(renderOrder).toEqual([
        t1.generationId,
        t4.generationId,
        t3.generationId,
        t2.generationId,
      ]);

      await localScheduler.stopSession();
    } finally {
      localScheduler.dispose();
    }
  });
});
