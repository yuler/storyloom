import { describe, expect, it } from "bun:test";
import type { CanvasEdge, CanvasNode } from "./schemas";
import type { EpisodeStoryboard } from "./schemas";
import {
  buildStoryboardCanvasSync,
  findShotIdsWithManualVideo,
  removeShotsFromCanvas,
  syncCharacterStylingOnCanvas,
} from "./storyboardCanvas";

const pos = { x: 0, y: 0 };
const nodes: CanvasNode[] = [
  { id: "c1", type: "character", position: pos, data: { characterId: "chr_1" } },
  { id: "i1", type: "image", position: pos, data: { assetId: "a" } },
  { id: "s1", type: "shot", position: pos, data: { shotId: "sht_1" } },
  { id: "v1", type: "video", position: pos, data: { label: "1" } },
  { id: "s2", type: "shot", position: pos, data: { shotId: "sht_2" } },
  { id: "v2", type: "video", position: pos, data: { assetId: "vid" } },
];
const edges: CanvasEdge[] = [
  { id: "e1", source: "c1", target: "s1" },
  { id: "e2", source: "i1", target: "s1" },
  { id: "e3", source: "s1", target: "v1" },
  { id: "e4", source: "c1", target: "s2" },
  { id: "e5", source: "s2", target: "v2" },
];

describe("storyboardCanvas replace helpers", () => {
  it("finds shots whose video node has an uploaded asset", () => {
    expect([...findShotIdsWithManualVideo(nodes, edges)]).toEqual(["sht_2"]);
  });

  it("removes shot, video and orphaned image nodes but keeps characters", () => {
    const res = removeShotsFromCanvas({
      nodes,
      edges,
      shotIds: new Set(["sht_1"]),
    });
    expect(res.nodes.map((n) => n.id)).toEqual(["c1", "s2", "v2"]);
    expect(res.edges.map((e) => e.id)).toEqual(["e4", "e5"]);
  });
});

describe("buildStoryboardCanvasSync placeByOrder", () => {
  const storyboard = {
    story: "",
    durationSec: 10,
    modeStrategy: "auto",
    characterIds: [],
    characterImageMap: {},
    styleHint: "",
    updatedAt: "",
    shots: [],
  } as unknown as EpisodeStoryboard;
  const plan = (order: number) =>
    ({
      id: `sb_${order}`,
      order,
      title: `t${order}`,
      durationSec: 4,
      mode: "ref2va",
      characterIds: [],
    }) as never;
  // Rows 1 and 3 exist (y = 80 and 620); row 2 (y = 350) is missing.
  const existing: CanvasNode[] = [1, 3].flatMap((o) => [
    { id: `s${o}`, type: "shot", position: { x: 700, y: 80 + (o - 1) * 270 }, data: { shotId: `sht_${o}` } },
    { id: `v${o}`, type: "video", position: { x: 1040, y: 80 + (o - 1) * 270 }, data: {} },
  ]) as CanvasNode[];

  it("puts an inserted shot back into its free slot", () => {
    const res = buildStoryboardCanvasSync({
      mode: "append",
      storyboard,
      pairs: [{ plan: plan(2), shot: { id: "sht_2" } }],
      existingNodes: existing,
      existingEdges: [],
      placeByOrder: true,
    });
    const added = res.nodes.find((n) => n.type === "shot" && n.data.shotId === "sht_2");
    expect(added?.position.y).toBe(350);
  });

  it("falls back below existing nodes when the slot is taken", () => {
    const res = buildStoryboardCanvasSync({
      mode: "append",
      storyboard,
      pairs: [{ plan: plan(3), shot: { id: "sht_9" } }],
      existingNodes: existing,
      existingEdges: [],
      placeByOrder: true,
    });
    const added = res.nodes.find((n) => n.type === "shot" && n.data.shotId === "sht_9");
    expect(added?.position.y).toBe(890);
  });
});

describe("syncCharacterStylingOnCanvas", () => {
  it("updates portrait image and merges duplicate nodes for the same character", () => {
    const dupNodes: CanvasNode[] = [
      { id: "c1", type: "character", position: pos, data: { characterId: "chr_1", imageIds: ["img_old"] } },
      { id: "c2", type: "character", position: pos, data: { characterId: "chr_1", imageIds: ["img_override"] } },
      { id: "s1", type: "shot", position: pos, data: { shotId: "sht_1" } },
      { id: "s2", type: "shot", position: pos, data: { shotId: "sht_2" } },
    ];
    const dupEdges: CanvasEdge[] = [
      { id: "e1", source: "c1", target: "s1" },
      { id: "e2", source: "c2", target: "s2" },
      { id: "e3", source: "c2", target: "s1" },
    ];

    const res = syncCharacterStylingOnCanvas({
      characterId: "chr_1",
      portraitImageId: "img_new",
      nodes: dupNodes,
      edges: dupEdges,
    });

    expect(res.updated).toBe(true);
    expect(res.nodes.filter((n) => n.type === "character")).toEqual([
      { id: "c1", type: "character", position: pos, data: { characterId: "chr_1", imageIds: ["img_new"] } },
    ]);
    expect(res.edges).toEqual([
      { id: "e1", source: "c1", target: "s1" },
      { id: "e2", source: "c1", target: "s2" },
    ]);
  });
});

describe("buildStoryboardCanvasSync horizontal keyframes", () => {
  it("lays out multi-keyframe images horizontally on each shot row without vertical overlap", () => {
    const storyboard = {
      story: "",
      durationSec: 12,
      modeStrategy: "auto",
      characterIds: [],
      characterImageMap: {},
      styleHint: "",
      updatedAt: "",
      shots: [],
    } as unknown as EpisodeStoryboard;

    const res = buildStoryboardCanvasSync({
      mode: "replace",
      storyboard,
      pairs: [
        {
          plan: {
            id: "sb_1",
            order: 1,
            title: "牌局",
            durationSec: 6,
            mode: "i2v",
            characterIds: [],
            imagePrompt: "首帧",
            keyframes: [
              { role: "first", prompt: "首帧" },
              { role: "middle", position: 50, prompt: "中间帧" },
              { role: "last", prompt: "尾帧" },
            ],
            videoPrompt: "v1",
            subtitle: "",
          },
          shot: { id: "sht_1" },
        },
        {
          plan: {
            id: "sb_2",
            order: 2,
            title: "落定",
            durationSec: 4,
            mode: "i2v",
            characterIds: [],
            imagePrompt: "首帧2",
            videoPrompt: "v2",
            subtitle: "",
          },
          shot: { id: "sht_2" },
        },
      ],
      existingNodes: [] as CanvasNode[],
      existingEdges: [] as CanvasEdge[],
    });

    const shot1 = res.nodes.find((n) => n.type === "shot" && n.data.shotId === "sht_1")!;
    const shot2 = res.nodes.find((n) => n.type === "shot" && n.data.shotId === "sht_2")!;
    const shot1Images = res.nodes
      .filter((n) => n.type === "image" && res.edges.some((e) => e.source === n.id && e.target === shot1.id))
      .sort((a, b) => a.position.x - b.position.x);
    const shot2Images = res.nodes.filter(
      (n) => n.type === "image" && res.edges.some((e) => e.source === n.id && e.target === shot2.id)
    );

    expect(shot1.position).toEqual({ x: 1140, y: 80 });
    expect(shot1Images.map((n) => n.position)).toEqual([
      { x: 380, y: 80 },
      { x: 600, y: 80 },
      { x: 820, y: 80 },
    ]);
    expect(shot2.position).toEqual({ x: 1140, y: 350 });
    expect(shot2Images.map((n) => n.position)).toEqual([{ x: 820, y: 350 }]);
  });
});
