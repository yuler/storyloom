import { describe, expect, it } from "bun:test";
import type {
  GenerationView,
  QueueSnapshot,
  QueueTaskView,
} from "@storyloom/shared";
import { QueryClient } from "@tanstack/react-query";
import {
  applyDataChangedToCache,
  patchGenerationsFromTasks,
  syncQueueSnapshotToCache,
} from "./sseCache";

function makeTask(overrides: Partial<QueueTaskView> = {}): QueueTaskView {
  return {
    id: "task_1",
    generationId: "gen_1",
    shotId: "shot_1",
    shotName: "镜 1",
    episodeId: "ep_1",
    episodeName: "第 1 集",
    projectName: "测试项目",
    status: "queued",
    error: null,
    assetId: null,
    ...overrides,
  };
}

function makeSnapshot(tasks: QueueTaskView[]): QueueSnapshot {
  return {
    running: tasks.some((t) => t.status === "running"),
    syncing: false,
    phase: null,
    currentGenerationId: tasks.find((t) => t.status === "running")?.generationId ?? null,
    session: null,
    externalSessions: [],
    run: null,
    tasks,
    logs: [],
    balance: null,
    ratePerHour: null,
    colabError: null,
    defaultBudget: 50,
    defaultIdleTimeoutMin: 10,
    autoStopWhenDone: true,
  };
}

function makeGen(overrides: Partial<GenerationView> = {}): GenerationView {
  return {
    id: "gen_1",
    shotId: "shot_1",
    status: "queued",
    error: null,
    assetId: null,
    assetUrl: null,
    mode: "i2v",
    seed: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("sseCache", () => {
  it("patches cached generations in-place without invalidating when task transitions queued -> running", () => {
    const qc = new QueryClient();
    const invalidated: unknown[][] = [];
    qc.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => {
      if (filters?.queryKey) invalidated.push(filters.queryKey);
      return Promise.resolve();
    }) as typeof qc.invalidateQueries;

    qc.setQueryData(["generations", "ep_1"], [makeGen({ id: "gen_1", status: "queued" })]);
    qc.setQueryData(["generations", "ep_2"], [makeGen({ id: "gen_2", shotId: "shot_2", status: "queued" })]);

    const prev = makeSnapshot([makeTask({ status: "queued" })]);
    const next = makeSnapshot([makeTask({ status: "running" })]);

    syncQueueSnapshotToCache(qc, prev, next);

    const ep1Gens = qc.getQueryData<GenerationView[]>(["generations", "ep_1"]);
    expect(ep1Gens?.[0]?.status).toBe("running");
    expect(invalidated).toEqual([]);
  });

  it("patches assetUrl immediately and scopes invalidation to only the affected episodeId when a task completes", () => {
    const qc = new QueryClient();
    const invalidated: unknown[][] = [];
    qc.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => {
      if (filters?.queryKey) invalidated.push(filters.queryKey);
      return Promise.resolve();
    }) as typeof qc.invalidateQueries;

    qc.setQueryData(["generations", "ep_1"], [makeGen({ id: "gen_1", status: "running" })]);

    const prev = makeSnapshot([makeTask({ episodeId: "ep_1", status: "running" })]);
    const next = makeSnapshot([
      makeTask({
        episodeId: "ep_1",
        status: "done",
        assetId: "asset_99",
      }),
    ]);

    syncQueueSnapshotToCache(qc, prev, next);

    const ep1Gens = qc.getQueryData<GenerationView[]>(["generations", "ep_1"]);
    expect(ep1Gens?.[0]?.status).toBe("done");
    expect(ep1Gens?.[0]?.assetId).toBe("asset_99");
    expect(ep1Gens?.[0]?.assetUrl).toBe("/api/assets/asset_99/file");

    // Must be scoped to ep_1, never global ["episode"] or ["generations"]
    expect(invalidated).toEqual([
      ["generations", "ep_1"],
      ["episode", "ep_1"],
    ]);
  });

  it("scopes data_changed invalidations by episodeId and projectId", () => {
    const qc = new QueryClient();
    const invalidated: unknown[][] = [];
    qc.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => {
      if (filters?.queryKey) invalidated.push(filters.queryKey);
      return Promise.resolve();
    }) as typeof qc.invalidateQueries;

    applyDataChangedToCache(qc, {
      resources: ["episodes", "generations", "assets"],
      episodeId: "ep_42",
      projectId: "proj_7",
      at: "2026-01-01T00:00:00.000Z",
    });

    expect(invalidated).toEqual([
      ["episode", "ep_42"],
      ["projectAssets", "proj_7"],
      ["generations", "ep_42"],
    ]);
  });

  it("detects unmatched generations when a newly enqueued task is not in cache", () => {
    const res = patchGenerationsFromTasks(
      [makeGen({ id: "gen_1" })],
      [makeTask({ generationId: "gen_new", status: "queued" })]
    );
    expect(res.changed).toBe(false);
    expect(res.allMatched).toBe(false);
  });
});
