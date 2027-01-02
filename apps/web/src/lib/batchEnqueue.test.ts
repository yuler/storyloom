import { describe, expect, it } from "bun:test";
import type { GenerationView, Shot } from "@storyloom/shared";
import { computeBatchEnqueueSummary } from "./batchEnqueue";

function makeShot(id: string, reviewStatus?: Shot["reviewStatus"]): Shot {
  return {
    id,
    episodeId: "ep1",
    sceneId: null,
    name: `Shot ${id}`,
    prompt: "",
    imagePrompt: "",
    subtitle: "",
    keyframePrompts: [],
    mode: "i2v",
    seed: 42,
    length: null,
    sortOrder: 0,
    continueFromPrev: false,
    reviewStatus: reviewStatus ?? "unreviewed",
    reviewNote: "",
    reviewUpdatedAt: null,
    createdAt: "",
    updatedAt: "",
  } as unknown as Shot;
}

function makeDoneGen(shotId: string, discardedAt: string | null = null): GenerationView {
  return {
    id: `g-${shotId}`,
    shotId,
    status: "done",
    assetPath: "/tmp/a.mp4",
    assetSize: 100,
    params: null,
    error: null,
    note: "",
    discardedAt,
    completedAt: "2026-01-01T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z",
  } as unknown as GenerationView;
}

describe("computeBatchEnqueueSummary", () => {
  it("prioritizes needs_rerun when any shot is marked needs_rerun", () => {
    const shots = [
      makeShot("1", "ok"),
      makeShot("2", "needs_rerun"),
      makeShot("3", "pending"),
    ];
    const gens = new Map<string, GenerationView[]>([
      ["1", [makeDoneGen("1")]],
      ["2", [makeDoneGen("2")]],
    ]);

    const summary = computeBatchEnqueueSummary(shots, gens);
    expect(summary.counts).toEqual({
      all: 3,
      needs_rerun: 1,
      needs_rerun_and_pending: 2,
      unrendered: 1,
      not_ok: 2,
      rendered: 2,
    });
    expect(summary.primary.filter).toBe("needs_rerun");
    expect(summary.primary.isRerun).toBe(true);
    expect(summary.options).toHaveLength(5);
  });

  it("recommends unrendered when partially rendered and none need rerun", () => {
    const shots = [makeShot("1", "ok"), makeShot("2", "unreviewed")];
    const gens = new Map<string, GenerationView[]>([
      ["1", [makeDoneGen("1")]],
    ]);

    const summary = computeBatchEnqueueSummary(shots, gens);
    expect(summary.primary.filter).toBe("unrendered");
    expect(summary.counts.unrendered).toBe(1);
  });
});
