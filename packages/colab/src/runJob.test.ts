import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Job, RunnerEvent } from "@storyloom/shared";
import { createDryRunBackend, createDryRunState, type DryRunOptions } from "./dryRunBackend";
import { runJob } from "./runJob";
import { createColabSession, renderShotsOnSession } from "./session";
import { assertUsageAuthorized, parseSessions, parseUsage } from "./usage";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "colab-test-"));
  mkdirSync(path.join(dir, "refs"));
  writeFileSync(path.join(dir, "refs/a.png"), "png");
  writeFileSync(path.join(dir, "refs/b.png"), "png");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function makeJob(ids: string[], gpu = "L4,A100"): Job {
  return {
    gpu,
    session: "storyloom-test",
    defaults: { width: 960, height: 544, steps: 8, fps: 24 },
    shots: ids.map((id) => ({
      id,
      mode: "i2v" as const,
      prompt: "p",
      seed: 1,
      ref_image: "refs/a.png",
    })),
  };
}

async function run(
  ids: string[],
  dry: DryRunOptions = {},
  extra: { budgetCu?: number; gpu?: string; signal?: AbortSignal } = {}
) {
  const events: RunnerEvent[] = [];
  const backend = createDryRunBackend({ stepMs: 0, ffmpeg: false, ...dry });
  const summary = await runJob({
    job: makeJob(ids),
    baseDir: dir,
    outDir: path.join(dir, "out"),
    backend,
    onEvent: (e) => events.push(e),
    ...extra,
  });
  return { events, summary, backend };
}

describe("runJob (dry-run backend)", () => {
  test("renders every shot and always stops the session", async () => {
    const { events, summary, backend } = await run(["g1", "g2"]);
    expect(summary.status).toBe("done");
    expect(summary.shots.g1.status).toBe("done");
    expect(await Bun.file(path.join(dir, "out/g2.mp4")).exists()).toBe(true);
    expect(backend.stopped).toEqual(["storyloom-test"]);
    expect(events[0]).toEqual({ type: "run_start", cu_before: 100 });
    expect(events.filter((e) => e.type === "shot_done")).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ type: "run_end", status: "done" });
    expect(summary.cuUsed).toBeCloseTo(0.4, 4);
  });

  test("falls back to the next GPU", async () => {
    const { events, summary } = await run(["g1"], { failGpus: ["L4"] });
    expect(summary.gpu).toBe("A100");
    const allocs = events.filter((e) => e.type === "alloc");
    expect(allocs.map((a) => a.type === "alloc" && a.ok)).toEqual([false, true]);
  });

  test("fails the run and does not stop when no GPU can be allocated", async () => {
    const { summary, backend } = await run(["g1"], { failGpus: ["L4", "A100"] });
    expect(summary.status).toBe("error");
    expect(backend.stopped).toEqual([]);
  });

  test("a failing shot does not stop the batch", async () => {
    const { summary, events } = await run(["g1", "g2", "g3"], { failShots: ["g2"] });
    expect(summary.status).toBe("done");
    expect(summary.shots.g1.status).toBe("done");
    expect(summary.shots.g2.status).toBe("failed");
    expect(summary.shots.g3.status).toBe("done");
    expect(events.filter((e) => e.type === "shot_error")).toHaveLength(1);
  });

  test("stops rendering once the CU budget is exceeded", async () => {
    const { summary } = await run(["g1", "g2", "g3"], { cuPerShot: 1 }, { budgetCu: 1.5 });
    expect(summary.status).toBe("budget");
    expect(summary.shots.g1.status).toBe("done");
    expect(summary.shots.g2.status).toBe("done");
    expect(summary.shots.g3.status).toBe("skipped");
  });

  test("abort stops the session and leaves remaining shots skipped", async () => {
    const controller = new AbortController();
    const events: RunnerEvent[] = [];
    const backend = createDryRunBackend({
      signal: controller.signal,
      stepMs: 0,
      ffmpeg: false,
    });
    const summary = await runJob({
      job: makeJob(["g1", "g2"]),
      baseDir: dir,
      outDir: path.join(dir, "out"),
      backend,
      signal: controller.signal,
      onEvent: (e) => {
        events.push(e);
        if (e.type === "shot_done") controller.abort();
      },
    });
    expect(summary.status).toBe("aborted");
    expect(summary.shots.g1.status).toBe("done");
    expect(summary.shots.g2.status).toBe("skipped");
    expect(backend.stopped).toEqual(["storyloom-test"]);
  });

  test("rejects a missing reference image before touching Colab", async () => {
    const job = makeJob(["g1"]);
    job.shots[0].ref_image = "refs/missing.png";
    await expect(
      runJob({
        job,
        baseDir: dir,
        outDir: path.join(dir, "out"),
        backend: createDryRunBackend({ stepMs: 0 }),
      })
    ).rejects.toThrow("Reference image not found");
  });
});

describe("parseUsage", () => {
  test("parses colab usage output", () => {
    const u = parseUsage(
      "Current balance: 200.00 compute units\nUsage rate: 1.76/hr\nActive assignments: 1"
    );
    expect(u).toMatchObject({ balance: 200, ratePerHour: 1.76, activeAssignments: 1 });
  });

  test("flags an expired colab login instead of trusting the balance", () => {
    expect(() =>
      assertUsageAuthorized(
        "To authorize colab-cli, visit this URL\n[colab] Warning: failed to fetch compute-unit info"
      )
    ).toThrow("未授权");
    expect(() => assertUsageAuthorized("Current balance: 200.00 compute units")).not.toThrow();
  });
});

describe("parseSessions", () => {
  test("parses empty and active colab sessions output", () => {
    expect(parseSessions("[colab] No active sessions found on server.")).toEqual([]);
    const parsed = parseSessions(
      [
        "[storyloom-run_1] m-s-abc123 | Hardware: L4 | Shape: STANDARD | Variant: GPU",
        "[?] m-s-orphan | Hardware: A100 | Shape: HIGH_RAM | Variant: GPU",
      ].join("\n")
    );
    expect(parsed).toEqual([
      {
        name: "storyloom-run_1",
        endpoint: "m-s-abc123",
        gpu: "L4",
        shape: "STANDARD",
        variant: "GPU",
        stoppable: true,
      },
      {
        name: "?",
        endpoint: "m-s-orphan",
        gpu: "A100",
        shape: "HIGH_RAM",
        variant: "GPU",
        stoppable: false,
      },
    ]);
  });
});

describe("persistent session primitives", () => {
  test("createColabSession allocates + pre-warms and renderShotsOnSession reuses without stopping", async () => {
    const state = createDryRunState({ balance: 50 });
    const backend = createDryRunBackend({ stepMs: 0, ffmpeg: false, state, failGpus: ["L4"] });

    const created = await createColabSession({
      session: "storyloom-s1",
      gpu: "L4,A100",
      backend,
      allocRetryDelayMs: 0,
    });
    expect(created.gpu).toBe("A100");
    expect(state.sessions.has("storyloom-s1")).toBe(true);

    const summary = await renderShotsOnSession({
      session: "storyloom-s1",
      job: makeJob(["g1"]),
      baseDir: dir,
      outDir: path.join(dir, "out"),
      backend,
      sessionCuBefore: created.cuBefore,
    });
    expect(summary.status).toBe("done");
    expect(summary.shots.g1.status).toBe("done");
    expect(state.stopped).toEqual([]);
    expect(state.sessions.has("storyloom-s1")).toBe(true);
  });

  test("renderShotsOnSession skips shots that shouldSkip flags", async () => {
    const state = createDryRunState({ balance: 50 });
    const backend = createDryRunBackend({ stepMs: 0, ffmpeg: false, state });
    const summary = await renderShotsOnSession({
      session: "storyloom-skip",
      job: makeJob(["g1", "g2", "g3"]),
      baseDir: dir,
      outDir: path.join(dir, "out-skip"),
      backend,
      shouldSkip: async (id) => id === "g2",
    });
    expect(summary.status).toBe("done");
    expect(summary.shots.g1.status).toBe("done");
    expect(summary.shots.g2.status).toBe("skipped");
    expect(summary.shots.g3.status).toBe("done");
  });

  test("renderShotsOnSession prefetches ref2va weights only when the batch has ref2va shots", async () => {
    const state = createDryRunState({ balance: 50 });
    const backend = createDryRunBackend({ stepMs: 0, ffmpeg: false, state });
    const base = {
      session: "storyloom-pf",
      baseDir: dir,
      outDir: path.join(dir, "out"),
      backend,
    };

    const i2vOnly = await renderShotsOnSession({ ...base, job: makeJob(["g1"]) });
    expect(i2vOnly.status).toBe("done");
    expect(state.phases).not.toContain("prefetch");

    const job = makeJob(["g2", "g3"]);
    job.shots[1] = {
      id: "g3",
      mode: "ref2va",
      prompt: "p",
      seed: 1,
      ref_images: ["refs/a.png", "refs/b.png"],
    };
    const mixed = await renderShotsOnSession({ ...base, job });
    expect(mixed.status).toBe("done");
    expect(state.phases.filter((p) => p === "prefetch")).toHaveLength(1);
  });

  test("a failing prefetch does not fail the batch", async () => {
    const state = createDryRunState({ balance: 50 });
    const base = createDryRunBackend({ stepMs: 0, ffmpeg: false, state });
    const logs: string[] = [];
    const backend = {
      ...base,
      async phase(...args: Parameters<typeof base.phase>) {
        if (args[1] === "prefetch") throw new Error("hf down");
        return base.phase(...args);
      },
    };
    const job = makeJob(["g1"]);
    job.shots[0] = {
      id: "g1",
      mode: "ref2va",
      prompt: "p",
      seed: 1,
      ref_images: ["refs/a.png"],
    };
    const summary = await renderShotsOnSession({
      session: "storyloom-pf2",
      job,
      baseDir: dir,
      outDir: path.join(dir, "out"),
      backend,
      log: (l) => logs.push(l),
    });
    expect(summary.status).toBe("done");
    expect(summary.shots.g1.status).toBe("done");
    expect(logs.some((l) => l.includes("后台预取"))).toBe(true);
  });

  test("createColabSession loops round-robin A100 <-> L4 until a GPU is allocated", async () => {
    const state = createDryRunState({ balance: 50 });
    const base = createDryRunBackend({ stepMs: 0, ffmpeg: false, state });
    const tried: string[] = [];
    const flakyBackend = {
      ...base,
      async allocate(session: string, gpu: string) {
        tried.push(gpu);
        // Fail round 1 (A100, L4) and succeed on round 2 A100.
        if (tried.length < 3) throw new Error(`412: ${gpu} unavailable`);
        await base.allocate(session, gpu);
      },
    };

    const created = await createColabSession({
      session: "storyloom-rr",
      gpu: "A100,L4",
      backend: flakyBackend,
      allocRetryDelayMs: 0,
    });
    expect(tried).toEqual(["A100", "L4", "A100"]);
    expect(created.gpu).toBe("A100");
  });

  test("runJob supports keepSession and reuseSession", async () => {
    const state = createDryRunState({ balance: 50 });
    const backend = createDryRunBackend({ stepMs: 0, ffmpeg: false, state });

    const first = await runJob({
      job: makeJob(["g1"]),
      baseDir: dir,
      outDir: path.join(dir, "out"),
      backend,
      keepSession: true,
    });
    expect(first.status).toBe("done");
    expect(state.stopped).toEqual([]);

    const second = await runJob({
      job: makeJob(["g2"]),
      baseDir: dir,
      outDir: path.join(dir, "out"),
      backend,
      reuseSession: true,
      keepSession: true,
    });
    expect(second.status).toBe("done");
    expect(state.stopped).toEqual([]);
  });
});
