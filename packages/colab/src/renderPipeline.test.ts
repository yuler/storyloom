import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Job, RunnerEvent } from "@storyloom/shared";
import { createDryRunBackend, createDryRunState } from "./dryRunBackend";
import { renderDynamicQueueOnSession, type DynamicShotSpec } from "./dynamicQueue";
import { prepareRemoteJob, prepareRemoteShot } from "./prepareJob";
import { runJob } from "./runJob";
import { renderShotsOnSession } from "./session";
import type { ColabBackend } from "./types";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "colab-pipeline-"));
  mkdirSync(path.join(dir, "refs"));
  writeFileSync(path.join(dir, "refs/a.png"), "png");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function makeJob(ids: string[]): Job {
  return {
    gpu: "L4",
    session: "storyloom-pipe",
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

describe("async render + download pipeline", () => {
  test("starts shot 2 render before shot 1 slow download finishes while capping concurrency", async () => {
    const timeline: string[] = [];
    let activeRenders = 0;
    let maxActiveRenders = 0;
    let activeDownloads = 0;
    let maxActiveDownloads = 0;

    const base = createDryRunBackend({
      stepMs: 10,
      downloadDelayMs: 60,
      ffmpeg: false,
    });
    const instrumented: ColabBackend = {
      ...base,
      async phase(session, action, shotId) {
        if (action === "render" && shotId) {
          activeRenders += 1;
          maxActiveRenders = Math.max(maxActiveRenders, activeRenders);
          timeline.push(`render_start:${shotId}`);
          try {
            await base.phase(session, action, shotId);
          } finally {
            timeline.push(`render_end:${shotId}`);
            activeRenders -= 1;
          }
          return;
        }
        await base.phase(session, action, shotId);
      },
      async download(session, fileName, localPath) {
        activeDownloads += 1;
        maxActiveDownloads = Math.max(maxActiveDownloads, activeDownloads);
        timeline.push(`download_start:${fileName}`);
        try {
          await base.download(session, fileName, localPath);
        } finally {
          timeline.push(`download_end:${fileName}`);
          activeDownloads -= 1;
        }
      },
    };

    const events: RunnerEvent[] = [];
    const outDir = path.join(dir, "out");
    const summary = await renderShotsOnSession({
      session: "storyloom-pipe",
      job: makeJob(["g1", "g2", "g3"]),
      baseDir: dir,
      outDir,
      backend: instrumented,
      onEvent: (e) => {
        events.push(e);
        if (e.type === "shot_done") {
          expect(existsSync(e.path)).toBe(true);
          timeline.push(`shot_done:${e.shot_id}`);
        }
      },
    });

    expect(summary.status).toBe("done");
    expect(maxActiveRenders).toBe(1);
    expect(maxActiveDownloads).toBe(1);
    // Shot 2's remote render starts before shot 1's download finishes.
    expect(timeline.indexOf("render_start:g2")).toBeLessThan(
      timeline.indexOf("download_end:g1.mp4")
    );
    expect(timeline.indexOf("render_start:g2")).toBeLessThan(
      timeline.indexOf("shot_done:g1")
    );
    // All clips exist and no .part files remain.
    for (const id of ["g1", "g2", "g3"]) {
      expect(summary.shots[id].status).toBe("done");
      expect(existsSync(path.join(outDir, `${id}.mp4`))).toBe(true);
      expect(existsSync(path.join(outDir, `${id}.mp4.part`))).toBe(false);
    }
    expect(events.filter((e) => e.type === "shot_done")).toHaveLength(3);
  });

  test("shot 1 download failure only fails shot 1 while shot 2 still succeeds", async () => {
    const events: RunnerEvent[] = [];
    const outDir = path.join(dir, "out-fail-dl");
    const backend = createDryRunBackend({
      stepMs: 5,
      downloadDelayMs: 30,
      failDownloads: ["g1"],
      ffmpeg: false,
    });

    const summary = await runJob({
      job: makeJob(["g1", "g2"]),
      baseDir: dir,
      outDir,
      backend,
      onEvent: (e) => events.push(e),
    });

    expect(summary.status).toBe("done");
    expect(summary.shots.g1.status).toBe("failed");
    expect(summary.shots.g1.error).toContain("download failed");
    expect(summary.shots.g2.status).toBe("done");
    expect(existsSync(path.join(outDir, "g1.mp4"))).toBe(false);
    expect(existsSync(path.join(outDir, "g1.mp4.part"))).toBe(false);
    expect(existsSync(path.join(outDir, "g2.mp4"))).toBe(true);
    expect(events.filter((e) => e.type === "shot_error").map((e) => e.type === "shot_error" && e.shot_id)).toEqual(["g1"]);
    expect(events.filter((e) => e.type === "shot_done").map((e) => e.type === "shot_done" && e.shot_id)).toEqual(["g2"]);
  });

  test("abort while shot 1 is downloading still finishes shot 1 and leaves shot 2 skipped", async () => {
    const controller = new AbortController();
    const events: RunnerEvent[] = [];
    const outDir = path.join(dir, "out-abort");
    const base = createDryRunBackend({
      signal: controller.signal,
      stepMs: 10,
      downloadDelayMs: 60,
      ffmpeg: false,
    });
    const backend: ColabBackend = {
      ...base,
      async download(session, fileName, localPath) {
        // Trigger abort as soon as g1 starts downloading, before g2 can finish.
        if (fileName === "g1.mp4") controller.abort();
        await base.download(session, fileName, localPath);
      },
    };

    const summary = await renderShotsOnSession({
      session: "storyloom-pipe",
      job: makeJob(["g1", "g2"]),
      baseDir: dir,
      outDir,
      backend,
      signal: controller.signal,
      onEvent: (e) => events.push(e),
    });

    expect(summary.status).toBe("aborted");
    expect(summary.shots.g1.status).toBe("done");
    expect(summary.shots.g2.status).toBe("skipped");
    expect(existsSync(path.join(outDir, "g1.mp4"))).toBe(true);
    expect(existsSync(path.join(outDir, "g2.mp4"))).toBe(false);
    expect(events.filter((e) => e.type === "shot_done").map((e) => e.type === "shot_done" && e.shot_id)).toEqual(["g1"]);
  });

  test("budget exceeded right after shot 1 render still finishes shot 1 download and skips shot 2", async () => {
    const timeline: string[] = [];
    const outDir = path.join(dir, "out-budget");
    const base = createDryRunBackend({
      stepMs: 5,
      downloadDelayMs: 50,
      cuPerShot: 1,
      ffmpeg: false,
    });
    const backend: ColabBackend = {
      ...base,
      async usage() {
        timeline.push("usage");
        return base.usage();
      },
      async download(session, fileName, localPath) {
        timeline.push(`download_start:${fileName}`);
        await base.download(session, fileName, localPath);
        timeline.push(`download_end:${fileName}`);
      },
    };

    const summary = await renderShotsOnSession({
      session: "storyloom-pipe",
      job: makeJob(["g1", "g2"]),
      baseDir: dir,
      outDir,
      backend,
      sessionCuBefore: 100,
      budgetCu: 1,
    });

    expect(summary.status).toBe("budget");
    expect(summary.shots.g1.status).toBe("done");
    expect(summary.shots.g2.status).toBe("skipped");
    expect(existsSync(path.join(outDir, "g1.mp4"))).toBe(true);
    expect(existsSync(path.join(outDir, "g2.mp4"))).toBe(false);
    // Budget check (usage) runs before g1's download finishes.
    const firstUsageAfterDlStart = timeline.indexOf(
      "usage",
      timeline.indexOf("download_start:g1.mp4")
    );
    expect(firstUsageAfterDlStart).toBeGreaterThan(-1);
    expect(firstUsageAfterDlStart).toBeLessThan(
      timeline.indexOf("download_end:g1.mp4")
    );
  });

  test("local clip short-circuits and remote-existing clip overlaps its download with next render", async () => {
    const outDir = path.join(dir, "out-cache");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, "g1.mp4"), "existing-local");

    const state = createDryRunState({ balance: 50 });
    state.rendered.add("g2.mp4");

    const timeline: string[] = [];
    const base = createDryRunBackend({
      state,
      stepMs: 10,
      downloadDelayMs: 50,
      ffmpeg: false,
    });
    const backend: ColabBackend = {
      ...base,
      async phase(session, action, shotId) {
        if (action === "render" && shotId) timeline.push(`render_start:${shotId}`);
        await base.phase(session, action, shotId);
      },
      async download(session, fileName, localPath) {
        timeline.push(`download_start:${fileName}`);
        await base.download(session, fileName, localPath);
        timeline.push(`download_end:${fileName}`);
      },
    };

    const summary = await renderShotsOnSession({
      session: "storyloom-pipe",
      job: makeJob(["g1", "g2", "g3"]),
      baseDir: dir,
      outDir,
      backend,
    });

    expect(summary.status).toBe("done");
    expect(state.phases).toEqual(["render:g3"]);
    expect(timeline).not.toContain("download_start:g1.mp4");
    expect(timeline.indexOf("render_start:g3")).toBeLessThan(
      timeline.indexOf("download_end:g2.mp4")
    );
  });

  test("overlaps slow usage() check with next shot render when budget is unset", async () => {
    const timeline: string[] = [];
    const base = createDryRunBackend({
      stepMs: 10,
      downloadDelayMs: 5,
      ffmpeg: false,
    });
    const backend: ColabBackend = {
      ...base,
      async usage() {
        timeline.push("usage_start");
        await new Promise((r) => setTimeout(r, 60));
        const res = await base.usage();
        timeline.push("usage_end");
        return res;
      },
      async phase(session, action, shotId) {
        if (action === "render" && shotId) timeline.push(`render_start:${shotId}`);
        await base.phase(session, action, shotId);
      },
    };

    const summary = await renderShotsOnSession({
      session: "storyloom-pipe",
      job: makeJob(["g1", "g2"]),
      baseDir: dir,
      outDir: path.join(dir, "out-usage-overlap"),
      backend,
      sessionCuBefore: 100,
    });

    expect(summary.status).toBe("done");
    // Shot 2 starts rendering before the post-shot-1 usage() call finishes.
    expect(timeline.indexOf("render_start:g2")).toBeLessThan(
      timeline.indexOf("usage_end")
    );
  });
});

describe("concurrent + pipelined ref upload", () => {
  test("prepareRemoteJob deduplicates identical bytes across i2v and ref2va with content hashes", () => {
    writeFileSync(path.join(dir, "refs/same1.png"), "identical-pixels");
    writeFileSync(path.join(dir, "refs/same2.png"), "identical-pixels");
    writeFileSync(path.join(dir, "refs/other.JPG"), "other-pixels");

    const job: Job = {
      gpu: "L4",
      session: "storyloom-hash",
      defaults: { width: 960, height: 544, steps: 8, fps: 24 },
      shots: [
        { id: "s1", mode: "i2v", prompt: "p", seed: 1, ref_image: "refs/same1.png" },
        {
          id: "s2",
          mode: "ref2va",
          prompt: "p",
          seed: 2,
          ref_images: ["refs/same2.png", "refs/other.JPG"],
        },
      ],
    };

    const prepared = prepareRemoteJob(job, dir);
    expect(prepared.uploads).toHaveLength(2);
    const s1 = prepared.job.shots[0] as unknown as { remote_ref_name: string };
    const s2 = prepared.job.shots[1] as unknown as { remote_ref_names: string[] };
    expect(s1.remote_ref_name).toMatch(/^[0-9a-f]{16}\.png$/);
    expect(s2.remote_ref_names[0]).toBe(s1.remote_ref_name);
    expect(s2.remote_ref_names[1]).toMatch(/^[0-9a-f]{16}\.jpg$/);
    expect(prepared.shotUploads.s1).toHaveLength(1);
    expect(prepared.shotUploads.s2).toHaveLength(2);
  });

  test("prepareRemoteJob registers last_frame and middle_frames for multi-frame i2v", () => {
    writeFileSync(path.join(dir, "refs/first.png"), "first-frame");
    writeFileSync(path.join(dir, "refs/mid.png"), "mid-frame");
    writeFileSync(path.join(dir, "refs/last.png"), "last-frame");

    const job: Job = {
      gpu: "L4",
      session: "storyloom-fl2v",
      defaults: { width: 960, height: 544, steps: 8, fps: 24 },
      shots: [
        {
          id: "s1",
          mode: "i2v",
          prompt: "p",
          seed: 1,
          ref_image: "refs/first.png",
          last_frame: "refs/last.png",
          middle_frames: [{ image: "refs/mid.png", position: 45 }],
        },
      ],
    };

    const prepared = prepareRemoteJob(job, dir);
    expect(prepared.uploads).toHaveLength(3);
    expect(prepared.shotUploads.s1).toHaveLength(3);
    const s1 = prepared.job.shots[0] as unknown as {
      remote_ref_name: string;
      remote_last_frame_name: string;
      remote_middle_frames: Array<{ name: string; position: number }>;
    };
    expect(s1.remote_ref_name).toMatch(/^[0-9a-f]{16}\.png$/);
    expect(s1.remote_last_frame_name).toMatch(/^[0-9a-f]{16}\.png$/);
    expect(s1.remote_middle_frames).toHaveLength(1);
    expect(s1.remote_middle_frames[0].position).toBe(45);
  });

  test("starts shot 1 render while remaining shots upload concurrently (capped at 3) and skips on 2nd batch", async () => {
    for (const name of ["r1.png", "r2.png", "r3.png", "r4.png", "r5.png"]) {
      writeFileSync(path.join(dir, "refs", name), `bytes-${name}`);
    }
    const job: Job = {
      gpu: "L4",
      session: "storyloom-up",
      defaults: { width: 960, height: 544, steps: 8, fps: 24 },
      shots: [
        { id: "g1", mode: "i2v", prompt: "p", seed: 1, ref_image: "refs/r1.png" },
        { id: "g2", mode: "i2v", prompt: "p", seed: 2, ref_image: "refs/r2.png" },
        { id: "g3", mode: "i2v", prompt: "p", seed: 3, ref_image: "refs/r3.png" },
        { id: "g4", mode: "i2v", prompt: "p", seed: 4, ref_image: "refs/r4.png" },
        { id: "g5", mode: "i2v", prompt: "p", seed: 5, ref_image: "refs/r5.png" },
      ],
    };

    const timeline: string[] = [];
    let activeUploads = 0;
    let maxActiveUploads = 0;
    let uploadCalls = 0;
    const state = createDryRunState({ balance: 50 });
    const base = createDryRunBackend({
      state,
      stepMs: 15,
      uploadDelayMs: 40,
      downloadDelayMs: 5,
      ffmpeg: false,
    });
    const instrumented: ColabBackend = {
      ...base,
      async uploadRef(session, upload) {
        activeUploads += 1;
        maxActiveUploads = Math.max(maxActiveUploads, activeUploads);
        const label = path.basename(upload.local);
        timeline.push(`upload_start:${label}`);
        try {
          const uploaded = await base.uploadRef(session, upload);
          if (uploaded) uploadCalls += 1;
          return uploaded;
        } finally {
          timeline.push(`upload_end:${label}`);
          activeUploads -= 1;
        }
      },
      async phase(session, action, shotId) {
        if (action === "render" && shotId) timeline.push(`render_start:${shotId}`);
        await base.phase(session, action, shotId);
      },
    };

    const summary = await renderShotsOnSession({
      session: "storyloom-up",
      job,
      baseDir: dir,
      outDir: path.join(dir, "out-up1"),
      backend: instrumented,
    });

    expect(summary.status).toBe("done");
    expect(uploadCalls).toBe(5);
    expect(maxActiveUploads).toBeGreaterThan(1);
    expect(maxActiveUploads).toBeLessThanOrEqual(3);
    // Shot 1 starts rendering before shot 5's ref finishes uploading.
    expect(timeline.indexOf("render_start:g1")).toBeLessThan(
      timeline.indexOf("upload_end:r5.png")
    );

    // Second batch on the same session reuses cached refs with 0 actual uploads.
    uploadCalls = 0;
    const summary2 = await renderShotsOnSession({
      session: "storyloom-up",
      job,
      baseDir: dir,
      outDir: path.join(dir, "out-up2"),
      backend: instrumented,
    });
    expect(summary2.status).toBe("done");
    expect(uploadCalls).toBe(0);
  });

  test("shot 1 ref upload failure only fails shot 1 while shot 2 still succeeds", async () => {
    writeFileSync(path.join(dir, "refs/bad.png"), "bad-ref");
    writeFileSync(path.join(dir, "refs/ok.png"), "ok-ref");
    const job: Job = {
      gpu: "L4",
      session: "storyloom-fail-up",
      defaults: { width: 960, height: 544, steps: 8, fps: 24 },
      shots: [
        { id: "g1", mode: "i2v", prompt: "p", seed: 1, ref_image: "refs/bad.png" },
        { id: "g2", mode: "i2v", prompt: "p", seed: 2, ref_image: "refs/ok.png" },
      ],
    };
    const events: RunnerEvent[] = [];
    const backend = createDryRunBackend({
      stepMs: 5,
      uploadDelayMs: 10,
      failUploads: ["bad.png"],
      ffmpeg: false,
    });

    const summary = await renderShotsOnSession({
      session: "storyloom-fail-up",
      job,
      baseDir: dir,
      outDir: path.join(dir, "out-fail-up"),
      backend,
      onEvent: (e) => events.push(e),
    });

    expect(summary.status).toBe("done");
    expect(summary.shots.g1.status).toBe("failed");
    expect(summary.shots.g1.error).toContain("upload failed");
    expect(summary.shots.g2.status).toBe("done");
    expect(
      events.filter((e) => e.type === "shot_error").map((e) => e.type === "shot_error" && e.shot_id)
    ).toEqual(["g1"]);
    expect(
      events.filter((e) => e.type === "shot_done").map((e) => e.type === "shot_done" && e.shot_id)
    ).toEqual(["g2"]);
  });
});

describe("dynamic queue pipeline (per-shot claim + pre-upload window)", () => {
  test("promotes a newly enqueued shot ahead of older queued shots mid-run and pre-uploads lookahead", async () => {
    for (const name of ["r1.png", "r2.png", "r3.png", "r4.png"]) {
      writeFileSync(path.join(dir, `refs/${name}`), `bytes-${name}`);
    }
    const defaults = { width: 960, height: 544, steps: 8, fps: 24 };
    const makeSpec = (id: string, ref: string, mode: "i2v" | "ref2va" = "i2v"): DynamicShotSpec => {
      const prepared = prepareRemoteShot(
        mode === "ref2va"
          ? { id, mode: "ref2va", prompt: id, seed: 1, ref_images: [`refs/${ref}`] }
          : { id, mode: "i2v", prompt: id, seed: 1, ref_image: `refs/${ref}` },
        dir
      );
      return { id, defaults, shot: prepared.shot, uploads: prepared.uploads };
    };

    const queue: DynamicShotSpec[] = [
      makeSpec("g1", "r1.png"),
      makeSpec("g2", "r2.png"),
      makeSpec("g3", "r3.png"),
    ];
    const listeners = new Set<() => void>();
    const renderOrder: string[] = [];
    const prefetchFlags: Array<{ shotId: string; prefetchRef2va: boolean }> = [];
    const base = createDryRunBackend({ stepMs: 15, uploadDelayMs: 5, downloadDelayMs: 30, ffmpeg: false });
    const instrumented: ColabBackend = {
      ...base,
      async phase(session, action, shotId, opts) {
        if (action === "render" && shotId) {
          renderOrder.push(shotId);
          prefetchFlags.push({
            shotId,
            prefetchRef2va: Boolean(opts?.prefetchRef2va),
          });
          // Mid-render of g1: enqueue a brand-new ref2va shot g4 and promote it to #1!
          if (shotId === "g1") {
            queue.unshift(makeSpec("g4", "r4.png", "ref2va"));
            for (const fn of listeners) fn();
          }
        }
        await base.phase(session, action, shotId, opts);
      },
    };

    const outDir = path.join(dir, "out-dyn");
    const summary = await renderDynamicQueueOnSession({
      session: "storyloom-dyn",
      gpu: "L4",
      outDir,
      backend: instrumented,
      claimNextShot: async () => queue.shift() ?? null,
      peekUpcomingShots: async (limit) => queue.slice(0, limit),
      hasQueuedRef2va: async () => queue.some((s) => s.shot.mode === "ref2va"),
      subscribeQueueChange: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    });

    expect(summary.status).toBe("done");
    // g4 was enqueued & promoted while g1 was rendering, so it runs immediately after g1!
    expect(renderOrder).toEqual(["g1", "g4", "g2", "g3"]);
    // All per-shot specs were uploaded independently (no shared job.json).
    for (const id of ["g1", "g2", "g3", "g4"]) {
      expect(base.state.uploadedShots.has(`storyloom-dyn:${id}`)).toBe(true);
      expect(existsSync(path.join(outDir, `${id}.mp4`))).toBe(true);
    }
    // No ref2va queued during g1 start, and g4 itself is ref2va (no background prefetch needed).
    expect(prefetchFlags[0]).toEqual({ shotId: "g1", prefetchRef2va: false });
    expect(prefetchFlags[1]).toEqual({ shotId: "g4", prefetchRef2va: false });
  });
});
