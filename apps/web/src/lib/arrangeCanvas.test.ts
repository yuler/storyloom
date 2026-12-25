import { describe, expect, it } from "bun:test";
import type { EpisodeStoryboard } from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";
import { arrangeCanvasNodes } from "./arrangeCanvas";

describe("arrangeCanvasNodes", () => {
  it("re-orders misplaced shots and their linked image/video nodes by storyboard order", () => {
    const nodes: StoryFlowNode[] = [
      { id: "c1", type: "character", position: { x: 120, y: 400 }, data: { characterId: "chr_1" } },
      { id: "s1", type: "shot", position: { x: 700, y: 80 }, data: { shotId: "sht_1" } },
      { id: "v1", type: "video", position: { x: 1040, y: 80 }, data: {} },
      { id: "s3", type: "shot", position: { x: 700, y: 620 }, data: { shotId: "sht_3" } },
      { id: "v3", type: "video", position: { x: 1040, y: 620 }, data: {} },
      // Misplaced shot 2 appended at the bottom
      { id: "i2", type: "image", position: { x: 380, y: 9000 }, data: {} },
      { id: "s2", type: "shot", position: { x: 700, y: 9000 }, data: { shotId: "sht_2" } },
      { id: "v2", type: "video", position: { x: 1040, y: 9000 }, data: {} },
    ];
    const edges: Edge[] = [
      { id: "e1", source: "s1", target: "v1" },
      { id: "e2", source: "i2", target: "s2" },
      { id: "e3", source: "s2", target: "v2" },
      { id: "e4", source: "s3", target: "v3" },
    ];
    const storyboard = {
      story: "",
      characterIds: [],
      shots: [
        { id: "p1", order: 1, title: "1", syncedShotId: "sht_1" },
        { id: "p2", order: 2, title: "2", syncedShotId: "sht_2" },
        { id: "p3", order: 3, title: "3", syncedShotId: "sht_3" },
      ],
    } as unknown as EpisodeStoryboard;

    const arranged = arrangeCanvasNodes(nodes, edges, storyboard);
    const pos = Object.fromEntries(arranged.map((n) => [n.id, n.position]));

    expect(pos.c1).toEqual({ x: 60, y: 80 });
    expect(pos.s1).toEqual({ x: 700, y: 80 });
    expect(pos.v1).toEqual({ x: 1040, y: 80 });
    expect(pos.i2).toEqual({ x: 380, y: 350 });
    expect(pos.s2).toEqual({ x: 700, y: 350 });
    expect(pos.v2).toEqual({ x: 1040, y: 350 });
    expect(pos.s3).toEqual({ x: 700, y: 620 });
    expect(pos.v3).toEqual({ x: 1040, y: 620 });
  });

  it("arranges multiple keyframe images of a shot horizontally in first -> middle -> last order", () => {
    const nodes: StoryFlowNode[] = [
      { id: "c1", type: "character", position: { x: 60, y: 80 }, data: { characterId: "chr_1" } },
      { id: "i1_first", type: "image", position: { x: 380, y: 80 }, data: {} },
      { id: "i1_mid", type: "image", position: { x: 380, y: 265 }, data: {} },
      { id: "i1_last", type: "image", position: { x: 380, y: 450 }, data: {} },
      { id: "s1", type: "shot", position: { x: 700, y: 80 }, data: { shotId: "sht_1" } },
      { id: "v1", type: "video", position: { x: 1040, y: 80 }, data: {} },
      { id: "i2_first", type: "image", position: { x: 380, y: 620 }, data: {} },
      { id: "s2", type: "shot", position: { x: 700, y: 620 }, data: { shotId: "sht_2" } },
      { id: "v2", type: "video", position: { x: 1040, y: 620 }, data: {} },
    ];
    const edges: Edge[] = [
      { id: "e_last", source: "i1_last", target: "s1", data: { frameRole: "last" } },
      { id: "e_first", source: "i1_first", target: "s1", data: { frameRole: "first" } },
      { id: "e_mid", source: "i1_mid", target: "s1", data: { frameRole: "middle", framePosition: 50 } },
      { id: "e_v1", source: "s1", target: "v1" },
      { id: "e_2f", source: "i2_first", target: "s2", data: { frameRole: "first" } },
      { id: "e_v2", source: "s2", target: "v2" },
    ];

    const arranged = arrangeCanvasNodes(nodes, edges, [
      { id: "sht_1", sortOrder: 0 },
      { id: "sht_2", sortOrder: 1 },
    ]);
    const pos = Object.fromEntries(arranged.map((n) => [n.id, n.position]));

    expect(pos.c1).toEqual({ x: 60, y: 80 });
    expect(pos.i1_first).toEqual({ x: 380, y: 80 });
    expect(pos.i1_mid).toEqual({ x: 600, y: 80 });
    expect(pos.i1_last).toEqual({ x: 820, y: 80 });
    expect(pos.s1).toEqual({ x: 1140, y: 80 });
    expect(pos.v1).toEqual({ x: 1480, y: 80 });

    expect(pos.i2_first).toEqual({ x: 820, y: 350 });
    expect(pos.s2).toEqual({ x: 1140, y: 350 });
    expect(pos.v2).toEqual({ x: 1480, y: 350 });
  });

  it("vertically centers image/shot/video per row and expands row gap for tall shot nodes", () => {
    const nodes: StoryFlowNode[] = [
      { id: "i1", type: "image", position: { x: 0, y: 0 }, measured: { width: 180, height: 180 }, data: {} },
      { id: "s1", type: "shot", position: { x: 0, y: 0 }, measured: { width: 256, height: 340 }, data: { shotId: "sht_1" } },
      { id: "v1", type: "video", position: { x: 0, y: 0 }, measured: { width: 256, height: 200 }, data: {} },
      { id: "s2", type: "shot", position: { x: 0, y: 0 }, measured: { width: 256, height: 200 }, data: { shotId: "sht_2" } },
    ];
    const edges: Edge[] = [
      { id: "e1", source: "i1", target: "s1" },
      { id: "e2", source: "s1", target: "v1" },
    ];

    const arranged = arrangeCanvasNodes(nodes, edges, [
      { id: "sht_1", sortOrder: 0 },
      { id: "sht_2", sortOrder: 1 },
    ]);
    const pos = Object.fromEntries(arranged.map((n) => [n.id, n.position]));

    // Row 1 height = 340 (center = 80 + 170 = 250)
    expect(pos.s1.y).toBe(80);
    expect(pos.i1.y).toBe(160); // 250 - 90
    expect(pos.v1.y).toBe(150); // 250 - 100
    // Row 2 starts after 340 + 60 = 400 -> 480 (no overlap)
    expect(pos.s2.y).toBe(480);
  });
});
