import { describe, expect, it } from "bun:test";
import type { GenerationView, Shot } from "@storyloom/shared";
import type { ImageFlowNode, StoryFlowNode } from "@/types/canvas";
import {
  isExcludedAutoHandoffSlot,
  resolveImageNodeAutoHandoff,
} from "./autoHandoff";

function makeShot(overrides: Partial<Shot> & { id: string }): Shot {
  return {
    episodeId: "ep_1",
    sceneId: "scn_1",
    sortOrder: 0,
    name: "镜 1",
    prompt: "test",
    imagePrompt: "",
    keyframePrompts: [],
    subtitle: "",
    mode: "i2v",
    modeManual: false,
    seed: 1,
    seedLocked: false,
    continueFromPrev: false,
    length: 192,
    reviewStatus: "unreviewed",
    reviewNote: "",
    reviewUpdatedAt: null,
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeGen(
  overrides: Partial<GenerationView> & { id: string; shotId: string }
): GenerationView {
  return {
    episodeId: "ep_1",
    status: "done",
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  } as GenerationView;
}

describe("resolveImageNodeAutoHandoff", () => {
  const s1 = makeShot({ id: "s1", sortOrder: 0, name: "镜 12：长镜段1" });
  const s2 = makeShot({
    id: "s2",
    sortOrder: 1,
    name: "镜 13：长镜段2",
    continueFromPrev: true,
  });
  const shotsById = new Map<string, Shot>([
    [s1.id, s1],
    [s2.id, s2],
  ]);

  it("detects waiting auto-handoff state and tracks whether preceding shot has video", () => {
    const imgNode: ImageFlowNode = {
      id: "img_2",
      type: "image",
      position: { x: 0, y: 0 },
      data: { label: "镜 13 首帧" },
    };
    const nodes: StoryFlowNode[] = [
      imgNode,
      { id: "n_s2", type: "shot", position: { x: 100, y: 0 }, data: { shotId: "s2" } },
    ];
    const edges = [{ source: "img_2", target: "n_s2", data: { frameRole: "first" } }];

    expect(
      resolveImageNodeAutoHandoff({ node: imgNode, nodes, edges, shotsById })
    ).toEqual({
      targetShotId: "s2",
      targetShotName: "镜 13：长镜段2",
      prevShotId: "s1",
      prevShotName: "镜 12：长镜段1",
      prevHasVideo: false,
      state: "waiting",
    });

    const gens = new Map<string, GenerationView[]>([
      ["s1", [makeGen({ id: "g1", shotId: "s1", status: "done" })]],
    ]);
    expect(
      resolveImageNodeAutoHandoff({
        node: imgNode,
        nodes,
        edges,
        shotsById,
        generationsByShotId: gens,
      })?.prevHasVideo
    ).toBe(true);
  });

  it("distinguishes extracted last frame vs manual override vs mirrored node vs last-frame edge", () => {
    const shotNode: StoryFlowNode = {
      id: "n_s2",
      type: "shot",
      position: { x: 100, y: 0 },
      data: { shotId: "s2" },
    };

    const extractedNode: ImageFlowNode = {
      id: "img_ext",
      type: "image",
      position: { x: 0, y: 0 },
      data: { assetId: "ast_1", extractedFromShotId: "s1" },
    };
    expect(
      resolveImageNodeAutoHandoff({
        node: extractedNode,
        nodes: [extractedNode, shotNode],
        edges: [{ source: "img_ext", target: "n_s2", data: { frameRole: "first" } }],
        shotsById,
      })?.state
    ).toBe("extracted");

    const manualNode: ImageFlowNode = {
      id: "img_man",
      type: "image",
      position: { x: 0, y: 0 },
      data: { assetId: "ast_manual" },
    };
    expect(
      resolveImageNodeAutoHandoff({
        node: manualNode,
        nodes: [manualNode, shotNode],
        edges: [{ source: "img_man", target: "n_s2", data: { frameRole: "first" } }],
        shotsById,
      })?.state
    ).toBe("manual_override");

    const mirroredNode: ImageFlowNode = {
      id: "img_mir",
      type: "image",
      position: { x: 0, y: 0 },
      data: { mirrorOfNodeId: "img_s1_last" },
    };
    expect(
      resolveImageNodeAutoHandoff({
        node: mirroredNode,
        nodes: [mirroredNode, shotNode],
        edges: [{ source: "img_mir", target: "n_s2", data: { frameRole: "first" } }],
        shotsById,
      })
    ).toBeNull();

    const lastFrameNode: ImageFlowNode = {
      id: "img_last",
      type: "image",
      position: { x: 0, y: 0 },
      data: { label: "镜 13 尾帧" },
    };
    expect(
      resolveImageNodeAutoHandoff({
        node: lastFrameNode,
        nodes: [lastFrameNode, shotNode],
        edges: [{ source: "img_last", target: "n_s2", data: { frameRole: "last" } }],
        shotsById,
      })
    ).toBeNull();
  });

  it("correctly evaluates isExcludedAutoHandoffSlot", () => {
    const emptyImg: ImageFlowNode = {
      id: "i1",
      type: "image",
      position: { x: 0, y: 0 },
      data: {},
    };
    const extractedImg: ImageFlowNode = {
      id: "i2",
      type: "image",
      position: { x: 0, y: 0 },
      data: { assetId: "a1", extractedFromShotId: "s1" },
    };
    const manualImg: ImageFlowNode = {
      id: "i3",
      type: "image",
      position: { x: 0, y: 0 },
      data: { assetId: "a2" },
    };
    const mirroredImg: ImageFlowNode = {
      id: "i4",
      type: "image",
      position: { x: 0, y: 0 },
      data: { mirrorOfNodeId: "prev_last" },
    };

    expect(
      isExcludedAutoHandoffSlot({ sourceNode: emptyImg, edgeData: { frameRole: "first" }, targetShot: s2 })
    ).toBe(true);
    expect(
      isExcludedAutoHandoffSlot({ sourceNode: extractedImg, edgeData: { frameRole: "first" }, targetShot: s2 })
    ).toBe(true);
    expect(
      isExcludedAutoHandoffSlot({ sourceNode: manualImg, edgeData: { frameRole: "first" }, targetShot: s2 })
    ).toBe(false);
    expect(
      isExcludedAutoHandoffSlot({ sourceNode: mirroredImg, edgeData: { frameRole: "first" }, targetShot: s2 })
    ).toBe(false);
    expect(
      isExcludedAutoHandoffSlot({ sourceNode: emptyImg, edgeData: { frameRole: "last" }, targetShot: s2 })
    ).toBe(false);
    expect(
      isExcludedAutoHandoffSlot({ sourceNode: emptyImg, edgeData: { frameRole: "first" }, targetShot: s1 })
    ).toBe(false);
  });
});
