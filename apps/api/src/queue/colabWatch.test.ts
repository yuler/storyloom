import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ColabAuthError,
  createDryRunBackend,
  createDryRunState,
  type ColabBackend,
  type DryRunState,
} from "@storyloom/colab";
import type { QueueSnapshot } from "@storyloom/shared";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";
import { saveUploadedFile } from "../lib/assets";
import {
  isBelowL4GpuSession,
  isGpuSession,
  isQualifyingGpuSession,
} from "./gpuTier";
import { Scheduler } from "./scheduler";

let tmpDir: string;
let ctx: DbContext;
const prevHome = process.env.STORYLOOM_HOME;

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

async function waitFor(
  predicate: () => Promise<boolean> | boolean,
  timeoutMs = 2_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-watch-"));
  process.env.STORYLOOM_HOME = tmpDir;
  ctx = await createDb();
});

afterAll(() => {
  ctx.close();
  if (prevHome === undefined) delete process.env.STORYLOOM_HOME;
  else process.env.STORYLOOM_HOME = prevHome;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("gpuTier classification", () => {
  it("accepts L4 and higher GPUs, flags below-L4 GPUs, and leaves CPU/TPU untouched", () => {
    for (const gpu of ["L4", "A100", "G4", "H100", "NVIDIA L4"]) {
      expect(isGpuSession({ variant: "GPU", gpu })).toBe(true);
      expect(isQualifyingGpuSession({ variant: "GPU", gpu })).toBe(true);
      expect(isBelowL4GpuSession({ variant: "GPU", gpu })).toBe(false);
    }

    for (const gpu of ["T4", "V100", "P100", "Tesla T4"]) {
      expect(isGpuSession({ variant: "GPU", gpu })).toBe(true);
      expect(isQualifyingGpuSession({ variant: "GPU", gpu })).toBe(false);
      expect(isBelowL4GpuSession({ variant: "GPU", gpu })).toBe(true);
    }

    for (const s of [
      { variant: "DEFAULT", gpu: "CPU" },
      { variant: "GPU", gpu: "CPU" },
      { variant: "GPU", gpu: "NONE" },
      { variant: "TPU", gpu: "v5e1" },
    ]) {
      expect(isQualifyingGpuSession(s)).toBe(false);
      expect(isBelowL4GpuSession(s)).toBe(false);
    }
  });
});

describe("Colab watch mode", () => {
  let activeScheduler: Scheduler | null = null;

  afterEach(async () => {
    if (activeScheduler) {
      activeScheduler.stopWatch();
      const snap = await activeScheduler.snapshot();
      if (snap.session) {
        await activeScheduler.stopSession().catch(() => {});
      }
      await activeScheduler.idle();
      activeScheduler.dispose();
      activeScheduler = null;
    }
  });

  function makeHarness(opts?: {
    dryState?: DryRunState;
    watchPollIntervalMs?: number;
    wrapBackend?: (base: ColabBackend) => ColabBackend;
  }) {
    const dryState = opts?.dryState ?? createDryRunState({ balance: 150 });
    const scheduler = new Scheduler(ctx.db, {
      defaultBudget: 20,
      defaultIdleTimeoutMin: 10,
      idleMinuteMs: 500,
      watchPollIntervalMs: opts?.watchPollIntervalMs ?? 30,
      log: () => {},
      createBackend: ({ signal }) => {
        const base = createDryRunBackend({
          signal,
          stepMs: 0,
          ffmpeg: false,
          state: dryState,
        });
        return opts?.wrapBackend ? opts.wrapBackend(base) : base;
      },
    });
    activeScheduler = scheduler;
    const app = createApp(ctx.db, { scheduler });
    return { dryState, scheduler, app };
  }

  async function seedShot(app: ReturnType<typeof createApp>) {
    const project = (await (
      await app.request("/api/projects", json("POST", { name: "WatchProj" }))
    ).json()) as { id: string; episodes: Array<{ id: string }> };
    const episodeId = project.episodes[0].id;
    const asset = await saveUploadedFile(
      ctx.db,
      new File([new Uint8Array([1, 2, 3])], "frame.png", { type: "image/png" })
    );
    const shot = (await (
      await app.request(
        "/api/shots",
        json("POST", { episodeId, prompt: "test shot", mode: "i2v" })
      )
    ).json()) as { id: string };
    await app.request(
      `/api/episodes/${episodeId}/canvas`,
      json("PUT", {
        nodes: [
          { id: "n_shot", type: "shot", position: { x: 0, y: 0 }, data: { shotId: shot.id } },
          { id: "n_img", type: "image", position: { x: 0, y: 0 }, data: { assetId: asset.id } },
        ],
        edges: [{ id: "e1", source: "n_img", target: "n_shot" }],
      })
    );
    return shot.id;
  }

  it("regular syncColab ignores below-L4 GPUs without adopting or terminating them", async () => {
    const { dryState, scheduler } = makeHarness();
    dryState.sessions.set("?", {
      name: "?",
      endpoint: "gpu-t4-s-001",
      gpu: "T4",
      shape: "Standard",
      variant: "GPU",
      stoppable: false,
    });

    await scheduler.syncColab();
    const snap = await scheduler.snapshot();
    expect(snap.session).toBeNull();
    expect(snap.externalSessions).toHaveLength(1);
    expect(snap.externalSessions[0].gpu).toBe("T4");
    expect(dryState.sessions.size).toBe(1);
  });

  it("terminates below-L4 GPUs during watch while preserving CPU sessions, then adopts L4+ with immediate pre-warm", async () => {
    let uploadCalls = 0;
    let setupCalls = 0;
    const { dryState, scheduler, app } = makeHarness({
      watchPollIntervalMs: 30,
      wrapBackend: (base) => ({
        ...base,
        async uploadWorker(session) {
          uploadCalls += 1;
          await base.uploadWorker(session);
        },
        async phase(session, action, shotId) {
          if (action === "setup") setupCalls += 1;
          await base.phase(session, action, shotId);
        },
      }),
    });

    dryState.sessions.set("?", {
      name: "?",
      endpoint: "gpu-t4-s-bad01",
      gpu: "T4",
      shape: "Standard",
      variant: "GPU",
      stoppable: false,
    });
    dryState.sessions.set("cpu-nb", {
      name: "cpu-nb",
      endpoint: "cpu-s-keep01",
      gpu: "CPU",
      shape: "Standard",
      variant: "DEFAULT",
      stoppable: true,
    });

    const startRes = await app.request(
      "/api/queue/watch/start",
      json("POST", { budget: 8, idleTimeoutMin: 25 })
    );
    expect(startRes.status).toBe(202);

    // Wait for first poll to auto-terminate T4 while keeping watch active and CPU untouched.
    await waitFor(async () => {
      const s = await scheduler.snapshot();
      return Boolean(s.watch?.active && s.watch.terminatedCount === 1);
    });

    const midSnap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(midSnap.session).toBeNull();
    expect(midSnap.watch?.active).toBe(true);
    expect(midSnap.watch?.terminatedCount).toBe(1);
    expect(midSnap.watch?.lastTerminated?.gpu).toBe("T4");
    expect(midSnap.externalSessions.map((s) => s.endpoint)).toEqual(["cpu-s-keep01"]);
    expect(dryState.sessions.has("cpu-nb")).toBe(true);

    // Cannot createSession while watching.
    const createConflict = await app.request(
      "/api/queue/session",
      json("POST", { gpu: "L4" })
    );
    expect(createConflict.status).toBe(409);

    // User allocates an anonymous L4 on Colab web -> watch adopts, turns off (one-shot), and pre-warms immediately even with empty queue.
    dryState.sessions.set("?", {
      name: "?",
      endpoint: "gpu-l4-s-good9999",
      gpu: "L4",
      shape: "Standard",
      variant: "GPU",
      stoppable: false,
    });

    await waitFor(async () => {
      const s = await scheduler.snapshot();
      return s.session?.status === "ready";
    });
    await scheduler.idle();

    const readySnap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(readySnap.watch).toBeNull();
    expect(readySnap.session?.adopted).toBe(true);
    expect(readySnap.session?.gpu).toBe("L4");
    expect(readySnap.session?.budget).toBe(8);
    expect(readySnap.session?.idleTimeoutMin).toBe(25);
    expect(readySnap.session?.idleDeadlineAt).not.toBeNull();
    expect(uploadCalls).toBe(1);
    expect(setupCalls).toBe(1);

    // Cannot startWatch while session is active.
    const watchConflict = await app.request("/api/queue/watch/start", json("POST", {}));
    expect(watchConflict.status).toBe(409);
  });

  it("watch adopts L4 and immediately pre-warms then renders already-queued shots", async () => {
    const { dryState, scheduler, app } = makeHarness({ watchPollIntervalMs: 30 });
    await scheduler.recover();
    await scheduler.setAutoStopWhenDone(false);

    const shotId = await seedShot(app);
    await app.request("/api/queue/enqueue", json("POST", { shotIds: [shotId] }));

    dryState.sessions.set("?", {
      name: "?",
      endpoint: "gpu-l4-s-render1",
      gpu: "L4",
      shape: "Standard",
      variant: "GPU",
      stoppable: false,
    });

    await app.request("/api/queue/watch/start", json("POST", { budget: 12 }));
    await waitFor(async () => {
      const s = await scheduler.snapshot();
      return s.tasks.some((t) => t.shotId === shotId && t.status === "done");
    });
    await scheduler.idle();

    const snap = await scheduler.snapshot();
    expect(snap.watch).toBeNull();
    expect(snap.session?.status).toBe("ready");
    expect(snap.session?.budget).toBe(12);
    expect(snap.tasks.filter((t) => t.shotId === shotId && t.status === "done")).toHaveLength(1);
  });

  it("releases session and keeps watch off if adopted pre-warm setup fails", async () => {
    let stopCalled = 0;
    const { dryState, scheduler, app } = makeHarness({
      watchPollIntervalMs: 30,
      wrapBackend: (base) => ({
        ...base,
        async phase(session, action, shotId) {
          if (action === "setup") throw new Error("setup exploded");
          await base.phase(session, action, shotId);
        },
        async stop(session) {
          stopCalled += 1;
          await base.stop(session);
        },
      }),
    });

    dryState.sessions.set("?", {
      name: "?",
      endpoint: "gpu-l4-s-fail01",
      gpu: "L4",
      shape: "Standard",
      variant: "GPU",
      stoppable: false,
    });

    await app.request("/api/queue/watch/start", json("POST", {}));
    await waitFor(async () => {
      const s = await scheduler.snapshot();
      return s.session === null && s.watch === null && Boolean(s.colabError);
    });
    await scheduler.idle();

    const snap = await scheduler.snapshot();
    expect(stopCalled).toBe(1);
    expect(snap.session).toBeNull();
    expect(snap.watch).toBeNull();
    expect(snap.colabError).toContain("setup exploded");
  });

  it("survives transient poll errors and stops watch on ColabAuthError", async () => {
    let calls = 0;
    let mode: "transient" | "ok" | "auth" = "transient";
    const { scheduler, app } = makeHarness({
      watchPollIntervalMs: 25,
      wrapBackend: (base) => ({
        ...base,
        async listSessions() {
          calls += 1;
          if (mode === "transient") {
            mode = "ok";
            throw new Error("SSLEOFError: temporary proxy drop");
          }
          if (mode === "auth") {
            throw new ColabAuthError("OAuth token expired");
          }
          return base.listSessions();
        },
      }),
    });

    await app.request("/api/queue/watch/start", json("POST", {}));
    await waitFor(async () => {
      const s = await scheduler.snapshot();
      return Boolean(s.watch?.active && s.watch.checks >= 2);
    });

    const stillWatching = await scheduler.snapshot();
    expect(stillWatching.watch?.active).toBe(true);
    expect(calls).toBeGreaterThanOrEqual(2);

    mode = "auth";
    await waitFor(async () => {
      const s = await scheduler.snapshot();
      return s.watch === null && Boolean(s.colabError);
    });

    const authStopped = await scheduler.snapshot();
    expect(authStopped.watch).toBeNull();
    expect(authStopped.colabError).toContain("OAuth token expired");
  });

  it("stops watch cleanly via POST /api/queue/watch/stop", async () => {
    const { scheduler, app } = makeHarness({ watchPollIntervalMs: 500 });
    await app.request("/api/queue/watch/start", json("POST", {}));
    await waitFor(async () => Boolean((await scheduler.snapshot()).watch?.active));

    const stopRes = await app.request("/api/queue/watch/stop", json("POST", {}));
    expect(stopRes.status).toBe(200);

    const snap = await scheduler.snapshot();
    expect(snap.watch).toBeNull();
  });
});
