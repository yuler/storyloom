import { describe, expect, it } from "bun:test";
import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";
import { mergeRemoteCanvasUpdate } from "./canvasMerge";

describe("mergeRemoteCanvasUpdate", () => {
  it("preserves local dragged positions while merging remote asset updates and new nodes", () => {
    const baseNodes: StoryFlowNode[] = [
      { id: "img1", type: "image", position: { x: 0, y: 0 }, data: { label: "首帧" } },
      { id: "shot1", type: "shot", position: { x: 200, y: 0 }, data: { shotId: "s1" } },
    ];
    const baseEdges: Edge[] = [{ id: "e1", source: "img1", target: "shot1" }];

    // User dragged shot1 to (420, 80) locally
    const localNodes: StoryFlowNode[] = [
      { id: "img1", type: "image", position: { x: 0, y: 0 }, data: { label: "首帧" } },
      { id: "shot1", type: "shot", position: { x: 420, y: 80 }, data: { shotId: "s1" } },
    ];
    const localEdges: Edge[] = [...baseEdges];

    // Meanwhile remote populated img1's generated asset and added a video node + edge
    const remoteNodes: StoryFlowNode[] = [
      {
        id: "img1",
        type: "image",
        position: { x: 0, y: 0 },
        data: {
          label: "首帧",
          assetId: "asset_1",
          assetUrl: "/api/assets/asset_1/file",
          filename: "frame.png",
        },
      },
      { id: "shot1", type: "shot", position: { x: 200, y: 0 }, data: { shotId: "s1" } },
      {
        id: "vid1",
        type: "video",
        position: { x: 500, y: 0 },
        data: { label: "视频输出", activeVersionId: "gen_1" },
      },
    ];
    const remoteEdges: Edge[] = [
      ...baseEdges,
      { id: "e2", source: "shot1", target: "vid1" },
    ];

    const merged = mergeRemoteCanvasUpdate({
      localNodes,
      localEdges,
      remoteNodes,
      remoteEdges,
      baseNodes,
      baseEdges,
    });

    expect(merged.changed).toBe(true);
    expect(merged.nodes.find((n) => n.id === "shot1")?.position).toEqual({
      x: 420,
      y: 80,
    });
    const mergedImg = merged.nodes.find((n) => n.id === "img1");
    expect(mergedImg?.type === "image" && mergedImg.data.assetId).toBe("asset_1");
    expect(mergedImg?.type === "image" && mergedImg.data.assetUrl).toBe(
      "/api/assets/asset_1/file"
    );
    expect(merged.nodes.find((n) => n.id === "vid1")).toBeDefined();
    expect(merged.edges.find((e) => e.id === "e2")).toBeDefined();
  });

  it("does not resurrect nodes or edges deleted locally", () => {
    const baseNodes: StoryFlowNode[] = [
      { id: "img1", type: "image", position: { x: 0, y: 0 }, data: {} },
      { id: "shot1", type: "shot", position: { x: 200, y: 0 }, data: { shotId: "s1" } },
    ];
    const baseEdges: Edge[] = [{ id: "e1", source: "img1", target: "shot1" }];

    // User deleted img1 and e1 locally
    const localNodes: StoryFlowNode[] = [baseNodes[1]!];
    const localEdges: Edge[] = [];

    const merged = mergeRemoteCanvasUpdate({
      localNodes,
      localEdges,
      remoteNodes: baseNodes,
      remoteEdges: baseEdges,
      baseNodes,
      baseEdges,
    });

    expect(merged.changed).toBe(false);
    expect(merged.nodes.map((n) => n.id)).toEqual(["shot1"]);
    expect(merged.edges).toEqual([]);
  });

  it("preserves conflicting local field edits while merging non-conflicting remote fields", () => {
    const baseNodes: StoryFlowNode[] = [
      { id: "img1", type: "image", position: { x: 0, y: 0 }, data: { label: "旧名" } },
    ];
    const localNodes: StoryFlowNode[] = [
      { id: "img1", type: "image", position: { x: 0, y: 0 }, data: { label: "本地新名" } },
    ];
    const remoteNodes: StoryFlowNode[] = [
      {
        id: "img1",
        type: "image",
        position: { x: 0, y: 0 },
        data: { label: "远端名", assetId: "a_new", assetUrl: "/api/assets/a_new/file" },
      },
    ];

    const merged = mergeRemoteCanvasUpdate({
      localNodes,
      localEdges: [],
      remoteNodes,
      remoteEdges: [],
      baseNodes,
      baseEdges: [],
    });

    expect(merged.changed).toBe(true);
    const img = merged.nodes[0];
    expect(img?.type === "image" && img.data.label).toBe("本地新名");
    expect(img?.type === "image" && img.data.assetId).toBe("a_new");
  });
});
