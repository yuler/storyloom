import { describe, expect, it } from "bun:test";
import type { GenerationView, Scene, Shot } from "@storyloom/shared";
import { orderEpisodeShots, resolveActiveVideoByShotId } from "./stitchUtils";

describe("stitchUtils multi-scene support", () => {
  it("orders shots by scene order before shot sortOrder", () => {
    const scenes = [
      { id: "scn_b", sortOrder: 1, createdAt: "2026-01-01T00:01:00Z" },
      { id: "scn_a", sortOrder: 0, createdAt: "2026-01-01T00:00:00Z" },
    ] as Scene[];
    const shots = [
      { id: "a1", sceneId: "scn_a", sortOrder: 0, createdAt: "2026-01-01T00:00:01Z" },
      { id: "b1", sceneId: "scn_b", sortOrder: 0, createdAt: "2026-01-01T00:01:01Z" },
      { id: "a2", sceneId: "scn_a", sortOrder: 1, createdAt: "2026-01-01T00:00:02Z" },
    ] as Shot[];

    expect(orderEpisodeShots(shots, null, scenes).map((s) => s.id)).toEqual([
      "a1",
      "a2",
      "b1",
    ]);
  });

  it("resolves active versions independently across multiple scene canvases without node ID collisions", () => {
    const canvas1 = {
      nodes: [
        { id: "n_shot", type: "shot" as const, position: { x: 0, y: 0 }, data: { shotId: "s1" } },
        { id: "n_vid", type: "video" as const, position: { x: 0, y: 0 }, data: { activeVersionId: "g1_old" } },
      ],
      edges: [{ id: "e1", source: "n_shot", target: "n_vid" }],
    };
    const canvas2 = {
      nodes: [
        { id: "n_shot", type: "shot" as const, position: { x: 0, y: 0 }, data: { shotId: "s2" } },
        { id: "n_vid", type: "video" as const, position: { x: 0, y: 0 }, data: { activeVersionId: "g2_old" } },
      ],
      edges: [{ id: "e1", source: "n_shot", target: "n_vid" }],
    };
    const gens = [
      { id: "g1_old", shotId: "s1", status: "done", assetUrl: "/1a.mp4", createdAt: "2026-01-01T00:00:01Z" },
      { id: "g1_new", shotId: "s1", status: "done", assetUrl: "/1b.mp4", createdAt: "2026-01-01T00:00:02Z" },
      { id: "g2_old", shotId: "s2", status: "done", assetUrl: "/2a.mp4", createdAt: "2026-01-01T00:00:01Z" },
      { id: "g2_new", shotId: "s2", status: "done", assetUrl: "/2b.mp4", createdAt: "2026-01-01T00:00:02Z" },
    ] as GenerationView[];

    const resolved = resolveActiveVideoByShotId([canvas1, canvas2], gens);
    expect(resolved.get("s1")?.id).toBe("g1_old");
    expect(resolved.get("s2")?.id).toBe("g2_old");
  });
});
