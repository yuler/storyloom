import { describe, expect, it } from "bun:test";
import type {
  GenerationView,
  QueueSnapshot,
  QueueTaskView,
} from "@storyloom/shared";
import { QueryClient } from "@tanstack/react-query";
import type { EpisodeDetail } from "@/lib/api";
import {
  applyDataChangedToCache,
  patchEpisodeShotsFromTasks,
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
    watch: null,
    phase: null,
    currentGenerationId:
      tasks.find((t) => t.status === "running")?.generationId ?? null,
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

function makeEpisode(shotCount = 1): EpisodeDetail {
  const shots = Array.from({ length: shotCount }, (_, i) => ({
    id: `shot_${i + 1}`,
    episodeId: "ep_1",
    sortOrder: i,
    name: `镜 ${i + 1}`,
    imagePrompt: "",
    keyframePrompts: [],
    prompt: "",
    subtitle: "",
    mode: "i2v" as const,
    modeManual: false,
    seed: 1,
    seedLocked: false,
    continueFromPrev: false,
    length: null,
    projectAssetIds: [],
    reviewStatus: "needs_rerun" as const,
    reviewNote: "",
    reviewUpdatedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }));

  const nodes = shots.flatMap((s, i) => [
    {
      id: `node_shot_${i + 1}`,
      type: "shot" as const,
      position: { x: 0, y: i * 200 },
      data: { shotId: s.id },
    },
    {
      id: `node_vid_${i + 1}`,
      type: "video" as const,
      position: { x: 300, y: i * 200 },
      data: {},
    },
  ]);

  const edges = shots.map((_, i) => ({
    id: `edge_${i + 1}`,
    source: `node_shot_${i + 1}`,
    target: `node_vid_${i + 1}`,
  }));

  return {
    id: "ep_1",
    projectId: "proj_1",
    name: "第 1 集",
    sortOrder: 0,
    defaults: {},
    storyboard: null,
    canvas: { nodes, edges },
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    shots,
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

    qc.setQueryData(
      ["generations", "ep_1"],
      [makeGen({ id: "gen_1", status: "queued" })]
    );
    qc.setQueryData(
      ["generations", "ep_2"],
      [makeGen({ id: "gen_2", shotId: "shot_2", status: "queued" })]
    );

    const prev = makeSnapshot([makeTask({ status: "queued" })]);
    const next = makeSnapshot([makeTask({ status: "running" })]);

    syncQueueSnapshotToCache(qc, prev, next);

    const ep1Gens = qc.getQueryData<GenerationView[]>(["generations", "ep_1"]);
    expect(ep1Gens?.[0]?.status).toBe("running");
    expect(invalidated).toEqual([]);
  });

  it("patches assetUrl, reviewStatus, and video activeVersionId in-place without invalidating ['episode']", () => {
    const qc = new QueryClient();
    const invalidated: unknown[][] = [];
    qc.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => {
      if (filters?.queryKey) invalidated.push(filters.queryKey);
      return Promise.resolve();
    }) as typeof qc.invalidateQueries;

    qc.setQueryData(["episode", "ep_1"], makeEpisode(1));
    qc.setQueryData(
      ["generations", "ep_1"],
      [makeGen({ id: "gen_1", status: "running" })]
    );

    const prev = makeSnapshot([
      makeTask({ episodeId: "ep_1", status: "running" }),
    ]);
    const next = makeSnapshot([
      makeTask({
        episodeId: "ep_1",
        status: "done",
        assetId: "asset_99",
        shotReviewStatus: "unreviewed",
      }),
    ]);

    syncQueueSnapshotToCache(qc, prev, next);

    const ep1Gens = qc.getQueryData<GenerationView[]>(["generations", "ep_1"]);
    expect(ep1Gens?.[0]?.status).toBe("done");
    expect(ep1Gens?.[0]?.assetId).toBe("asset_99");
    expect(ep1Gens?.[0]?.assetUrl).toBe("/api/assets/asset_99/file");

    const ep1 = qc.getQueryData<EpisodeDetail>(["episode", "ep_1"]);
    expect(ep1?.shots[0]?.reviewStatus).toBe("unreviewed");
    const vidNode = ep1?.canvas.nodes.find((n) => n.id === "node_vid_1");
    expect(vidNode?.data?.activeVersionId).toBe("gen_1");

    // Must never invalidate ["episode"] or ["episode", "ep_1"] on task completion.
    expect(invalidated).toEqual([["generations", "ep_1"]]);
  });

  it("avoids episode refetches across a 30-shot batch render", () => {
    const qc = new QueryClient();
    const invalidated: unknown[][] = [];
    qc.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => {
      if (filters?.queryKey) invalidated.push(filters.queryKey);
      return Promise.resolve();
    }) as typeof qc.invalidateQueries;

    const shotCount = 30;
    qc.setQueryData(["episode", "ep_1"], makeEpisode(shotCount));
    qc.setQueryData(
      ["generations", "ep_1"],
      Array.from({ length: shotCount }, (_, i) =>
        makeGen({
          id: `gen_${i + 1}`,
          shotId: `shot_${i + 1}`,
          status: "queued",
        })
      )
    );

    let prev = makeSnapshot(
      Array.from({ length: shotCount }, (_, i) =>
        makeTask({
          id: `task_${i + 1}`,
          generationId: `gen_${i + 1}`,
          shotId: `shot_${i + 1}`,
          status: "queued",
        })
      )
    );

    for (let i = 0; i < shotCount; i++) {
      const next = makeSnapshot(
        prev.tasks.map((t, idx) =>
          idx === i
            ? {
                ...t,
                status: "done" as const,
                assetId: `asset_${i + 1}`,
                shotReviewStatus: "unreviewed" as const,
              }
            : t
        )
      );
      syncQueueSnapshotToCache(qc, prev, next);
      prev = next;
    }

    // Zero ["episode"] or ["episode", "ep_1"] invalidations across all 30 shots.
    const episodeInvalidations = invalidated.filter((k) => k[0] === "episode");
    expect(episodeInvalidations).toEqual([]);

    const ep = qc.getQueryData<EpisodeDetail>(["episode", "ep_1"]);
    const vid30 = ep?.canvas.nodes.find((n) => n.id === "node_vid_30");
    expect(vid30?.data?.activeVersionId).toBe("gen_30");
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

  it("skips self-originated data_changed echoes matching localClientId", () => {
    const qc = new QueryClient();
    const invalidated: unknown[][] = [];
    qc.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => {
      if (filters?.queryKey) invalidated.push(filters.queryKey);
      return Promise.resolve();
    }) as typeof qc.invalidateQueries;

    applyDataChangedToCache(
      qc,
      {
        resources: ["shots", "episodes"],
        episodeId: "ep_42",
        shotId: "shot_1",
        clientId: "tab_abc",
        at: "2026-01-01T00:00:00.000Z",
      },
      "tab_abc"
    );

    expect(invalidated).toEqual([]);

    // Events from another client (CLI / Extension / other tab) still invalidate.
    applyDataChangedToCache(
      qc,
      {
        resources: ["shots", "episodes"],
        episodeId: "ep_42",
        shotId: "shot_1",
        clientId: "cli_xyz",
        at: "2026-01-01T00:00:00.000Z",
      },
      "tab_abc"
    );
    expect(invalidated).toEqual([["episode", "ep_42"]]);
  });

  it("detects unmatched generations when a newly enqueued task is not in cache", () => {
    const res = patchGenerationsFromTasks(
      [makeGen({ id: "gen_1" })],
      [makeTask({ generationId: "gen_new", status: "queued" })]
    );
    expect(res.changed).toBe(false);
    expect(res.allMatched).toBe(false);
  });

  it("keeps episode reference unchanged when tasks carry no relevant changes", () => {
    const ep = makeEpisode(1);
    const res = patchEpisodeShotsFromTasks(ep, [makeTask({ status: "running" })]);
    expect(res.changed).toBe(false);
    expect(res.next).toBe(ep);
  });
});
