import { describe, expect, it } from "bun:test";
import { orderEpisodeShots } from "./shotOrder";

describe("orderEpisodeShots", () => {
  it("groups shots by scene sortOrder before shot sortOrder in multi-scene episodes", () => {
    const scenes = [
      { id: "scn_2", sortOrder: 1, createdAt: "2026-01-01T00:01:00Z" },
      { id: "scn_1", sortOrder: 0, createdAt: "2026-01-01T00:00:00Z" },
    ];
    const shots = [
      { id: "s1_0", sceneId: "scn_1", sortOrder: 0, createdAt: "2026-01-01T00:00:01Z" },
      { id: "s2_0", sceneId: "scn_2", sortOrder: 0, createdAt: "2026-01-01T00:01:01Z" },
      { id: "s1_1", sceneId: "scn_1", sortOrder: 1, createdAt: "2026-01-01T00:00:02Z" },
      { id: "s2_1", sceneId: "scn_2", sortOrder: 1, createdAt: "2026-01-01T00:01:02Z" },
      { id: "orphan", sceneId: null, sortOrder: 0, createdAt: "2026-01-01T00:00:00Z" },
    ];

    const ordered = orderEpisodeShots(shots, { scenes });
    expect(ordered.map((s) => s.id)).toEqual([
      "s1_0",
      "s1_1",
      "s2_0",
      "s2_1",
      "orphan",
    ]);
  });

  it("falls back to storyboard shot order for single-scene legacy episodes", () => {
    const shots = [
      { id: "a", sceneId: "scn_1", sortOrder: 0, createdAt: "2026-01-01T00:00:01Z" },
      { id: "b", sceneId: "scn_1", sortOrder: 1, createdAt: "2026-01-01T00:00:02Z" },
      { id: "c", sceneId: "scn_1", sortOrder: 2, createdAt: "2026-01-01T00:00:03Z" },
    ];
    const ordered = orderEpisodeShots(shots, {
      scenes: [{ id: "scn_1", sortOrder: 0 }],
      storyboardShots: [
        { order: 1, syncedShotId: "b" },
        { order: 2, syncedShotId: "a" },
      ],
    });
    expect(ordered.map((s) => s.id)).toEqual(["b", "a", "c"]);
  });
});
