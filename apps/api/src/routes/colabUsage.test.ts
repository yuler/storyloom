import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ColabUsageResponse } from "@storyloom/shared";
import { createApp } from "../app";
import { createDb } from "../db";
import { backfillColabShotRuns } from "../db/backfillColabUsage";
import {
  colabShotRuns,
  episodes,
  generations,
  projects,
  runs,
  shots,
  tasks,
} from "../db/schema";
import { computeEstimatedShotCu, parseRemoteMetrics } from "../queue/colabMetrics";

describe("colab usage API & telemetry", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function setupApp() {
    const dir = mkdtempSync(path.join(tmpdir(), "storyloom-colab-usage-test-"));
    tempDirs.push(dir);
    const { db, sqlite } = createDb(path.join(dir, "test.sqlite"));
    const app = createApp(db);
    return { db, sqlite, app };
  }

  it("computes per-shot CU from renderSec (or totalSec fallback) and parses remote metrics", () => {
    expect(computeEstimatedShotCu(1.8, 120, 150)).toBeCloseTo(0.06, 4);
    expect(computeEstimatedShotCu(1.8, null, 180)).toBeCloseTo(0.09, 4);
    expect(computeEstimatedShotCu(null, 120, 150)).toBeNull();

    const parsed = parseRemoteMetrics({
      gpu: { gpu_name: "NVIDIA L4", vram_gb: 22.5 },
      timings_sec: {
        setup_comfyui: 20.4,
        download_weights: 45.2,
        start_server: 8.1,
        total_setup: 73.7,
      },
      shots: [{ id: "gen_1", elapsed_sec: 112.5 }],
    });
    expect(parsed.gpuName).toBe("NVIDIA L4");
    expect(parsed.vramGb).toBe(22.5);
    expect(parsed.setupComfyuiSec).toBe(20.4);
    expect(parsed.shotElapsedSec.get("gen_1")).toBe(112.5);
  });

  it("aggregates shot KPIs, GPU x mode benchmarks, overhead breakdown, and dual views", async () => {
    const { db, sqlite, app } = setupApp();
    try {
      const now = Date.now();
      const runStart = new Date(now - 600_000).toISOString();
      const runEnd = new Date(now - 60_000).toISOString();

      db.insert(runs)
        .values({
          id: "run_1",
          sessionName: "storyloom-run_1",
          gpu: "L4",
          gpuName: "NVIDIA L4",
          vramGb: 22.5,
          colabUser: "alice@example.com",
          cuBefore: 100,
          cuAfter: 99.7,
          cuUsed: 0.3,
          budget: 20,
          ratePerHour: 1.8,
          allocateSec: 15,
          setupSec: 85,
          setupComfyuiSec: 25,
          downloadWeightsSec: 50,
          startServerSec: 10,
          idleSec: 60,
          stopReason: "auto_done",
          status: "completed",
          createdAt: runStart,
          endedAt: runEnd,
        })
        .run();

      db.insert(colabShotRuns)
        .values([
          {
            id: "csr_1",
            runId: "run_1",
            taskId: "tsk_1",
            generationId: "gen_1",
            projectId: "prj_1",
            projectName: "测试项目",
            episodeId: "ep_1",
            episodeName: "第 1 集",
            shotId: "sht_1",
            shotName: "镜头 1",
            colabUser: "alice@example.com",
            gpu: "L4",
            gpuName: "NVIDIA L4",
            mode: "i2v",
            width: 832,
            height: 480,
            length: 81,
            steps: 20,
            refImageCount: 1,
            seed: 42,
            status: "done",
            failureStage: null,
            error: null,
            startedAt: new Date(now - 450_000).toISOString(),
            endedAt: new Date(now - 300_000).toISOString(),
            uploadWaitSec: 1.2,
            renderSec: 140,
            downloadSec: 8.8,
            totalSec: 150,
            outputBytes: 4_200_000,
            ratePerHour: 1.8,
            estimatedCu: 0.07,
          },
          {
            id: "csr_2",
            runId: "run_1",
            taskId: "tsk_2",
            generationId: "gen_2",
            projectId: "prj_1",
            projectName: "测试项目",
            episodeId: "ep_1",
            episodeName: "第 1 集",
            shotId: "sht_2",
            shotName: "镜头 2",
            colabUser: "alice@example.com",
            gpu: "L4",
            gpuName: "NVIDIA L4",
            mode: "ref2va",
            width: 832,
            height: 480,
            length: 81,
            steps: 20,
            refImageCount: 2,
            seed: 99,
            status: "failed",
            failureStage: "render",
            error: "CUDA out of memory",
            startedAt: new Date(now - 290_000).toISOString(),
            endedAt: new Date(now - 200_000).toISOString(),
            uploadWaitSec: 0.5,
            renderSec: 89.5,
            downloadSec: null,
            totalSec: 90,
            outputBytes: null,
            ratePerHour: 1.8,
            estimatedCu: 0.0448,
          },
        ])
        .run();

      // Default shots view
      const resShots = await app.request("/api/usage/colab?range=today&view=shots");
      expect(resShots.status).toBe(200);
      const body = (await resShots.json()) as ColabUsageResponse;

      expect(body.granularity).toBe("hour");
      expect(body.timeline).toHaveLength(24);
      expect(body.summary.totalShots).toBe(2);
      expect(body.summary.doneShots).toBe(1);
      expect(body.summary.failedShots).toBe(1);
      expect(body.summary.successRate).toBe(50);
      expect(body.summary.totalSessions).toBe(1);
      expect(body.summary.totalSessionCuUsed).toBeCloseTo(0.3, 4);
      expect(body.summary.avgRenderSec).toBe(140);
      expect(body.summary.overhead.setupSec).toBe(100);
      expect(body.summary.overhead.idleSec).toBe(60);
      expect(body.benchmarks).toHaveLength(2);
      expect(body.shots).toHaveLength(2);
      expect(body.shots[0]?.id).toBe("csr_2");
      expect(body.options.gpus).toEqual(["L4"]);
      expect(body.options.accounts).toEqual(["alice@example.com"]);

      // Sessions view
      const resSessions = await app.request(
        "/api/usage/colab?range=7d&view=sessions"
      );
      const sessBody = (await resSessions.json()) as ColabUsageResponse;
      expect(sessBody.view).toBe("sessions");
      expect(sessBody.sessions).toHaveLength(1);
      expect(sessBody.sessions[0]?.stopReason).toBe("auto_done");
      expect(sessBody.sessions[0]?.shotCount).toBe(2);
      expect(sessBody.sessions[0]?.doneShots).toBe(1);
      expect(sessBody.sessions[0]?.failedShots).toBe(1);
      expect(sessBody.sessions[0]?.wallSec).toBe(540);
    } finally {
      sqlite.close();
    }
  });

  it("filters by project/episode and apportions shared session CU", async () => {
    const { db, sqlite, app } = setupApp();
    try {
      const now = Date.now();
      const iso = (ms: number) => new Date(now - ms).toISOString();
      db.insert(runs)
        .values([
          {
            id: "run_a",
            sessionName: "storyloom-run_a",
            gpu: "L4",
            cuUsed: 1,
            allocateSec: 10,
            setupSec: 90,
            idleSec: 40,
            status: "completed",
            createdAt: iso(900_000),
            endedAt: iso(300_000),
          },
          {
            id: "run_idle",
            sessionName: "storyloom-run_idle",
            gpu: "L4",
            cuUsed: 0.5,
            status: "completed",
            createdAt: iso(800_000),
            endedAt: iso(700_000),
          },
        ])
        .run();
      const base = {
        runId: "run_a",
        gpu: "L4",
        mode: "i2v",
        status: "done",
        refImageCount: 0,
        endedAt: iso(400_000),
      };
      db.insert(colabShotRuns)
        .values([
          { ...base, id: "s1", projectId: "p1", projectName: "甲", episodeId: "e1", episodeName: "EP1", shotName: "a", renderSec: 300, estimatedCu: 0.15 },
          { ...base, id: "s2", projectId: "p1", projectName: "甲", episodeId: "e2", episodeName: "EP2", shotName: "b", renderSec: 100, estimatedCu: 0.05, status: "failed" },
          { ...base, id: "s3", projectId: "p2", projectName: "乙", episodeId: "e3", episodeName: "EP1", shotName: "c", renderSec: 100, estimatedCu: 0.05 },
          { ...base, id: "s4", runId: null, projectId: null, shotName: "orphan" },
        ])
        .run();

      const get = async (qs: string) =>
        (await (await app.request(`/api/usage/colab?range=today&${qs}`)).json()) as ColabUsageResponse;

      const all = await get("view=sessions");
      expect(all.summary.totalSessions).toBe(2);
      expect(all.summary.totalSessionCuUsed).toBeCloseTo(1.5, 4);
      expect(all.options.projects.map((p) => p.name)).toEqual(["甲", "乙"]);
      expect(all.options.projects[0]?.episodes.map((e) => e.id)).toEqual(["e1", "e2"]);
      expect(all.options.hasUnassignedProject).toBe(true);
      expect(all.sessions.every((s) => s.attributedCu === null)).toBe(true);

      // p1 has 400 of 500 active seconds in run_a; status filter must not change the share.
      const p1 = await get("view=sessions&project=p1&status=done");
      expect(p1.filters.project).toBe("p1");
      expect(p1.summary.totalSessions).toBe(1);
      expect(p1.summary.totalSessionCuUsed).toBeCloseTo(0.8, 4);
      expect(p1.summary.overhead.renderSec).toBe(400);
      expect(p1.summary.overhead.setupSec).toBe(80);
      expect(p1.summary.overhead.idleSec).toBe(32);
      expect(p1.sessions[0]?.attributedCu).toBeCloseTo(0.8, 4);
      expect(p1.summary.totalShots).toBe(1);

      const e2 = await get("view=shots&project=p1&episode=e2");
      expect(e2.summary.totalShots).toBe(1);
      expect(e2.shots[0]?.id).toBe("s2");
      expect(e2.summary.totalSessionCuUsed).toBeCloseTo(0.2, 4);

      const none = await get("view=shots&project=none&episode=e2");
      expect(none.filters.episode).toBe("all");
      expect(none.shots.map((s) => s.id)).toEqual(["s4"]);
      expect(none.summary.totalSessions).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("idempotently backfills historical finished tasks into colab_shot_runs", () => {
    const { db, sqlite } = setupApp();
    try {
      const now = new Date().toISOString();
      db.insert(projects)
        .values({ id: "prj_h", name: "老项目", createdAt: now, updatedAt: now })
        .run();
      db.insert(episodes)
        .values({
          id: "ep_h",
          projectId: "prj_h",
          name: "EP01",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      db.insert(shots)
        .values({
          id: "sht_h",
          episodeId: "ep_h",
          name: "历史镜头",
          mode: "i2v",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      db.insert(runs)
        .values({
          id: "run_h",
          sessionName: "storyloom-run_h",
          gpu: "A100",
          cuUsed: 1.2,
          status: "completed",
          createdAt: now,
          endedAt: now,
        })
        .run();
      db.insert(generations)
        .values({
          id: "gen_h",
          shotId: "sht_h",
          status: "done",
          paramsSnapshotJson: JSON.stringify({
            shotName: "历史镜头",
            mode: "i2v",
            prompt: "test",
            width: 832,
            height: 480,
            length: 81,
            steps: 20,
            fps: 16,
            gpu: "A100",
            seed: 7,
            refImageAssetId: "ast_1",
          }),
          createdAt: now,
        })
        .run();
      db.insert(tasks)
        .values({
          id: "tsk_h",
          generationId: "gen_h",
          runId: "run_h",
          status: "done",
          attempts: 1,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      backfillColabShotRuns(db);
      backfillColabShotRuns(db); // idempotent

      const rows = db.select().from(colabShotRuns).all();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.projectName).toBe("老项目");
      expect(rows[0]?.episodeName).toBe("EP01");
      expect(rows[0]?.shotName).toBe("历史镜头");
      expect(rows[0]?.gpu).toBe("A100");
      expect(rows[0]?.mode).toBe("i2v");
      expect(rows[0]?.refImageCount).toBe(1);
    } finally {
      sqlite.close();
    }
  });
});
