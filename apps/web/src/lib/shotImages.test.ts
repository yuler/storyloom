import { describe, expect, it } from "bun:test";
import type { Character } from "@storyloom/shared";
import type { StoryFlowNode } from "@/types/canvas";
import { listShotLinkedImages } from "./shotImages";

const character = {
  id: "c1",
  name: "林夏",
  images: [
    {
      id: "i1",
      characterId: "c1",
      kind: "portrait",
      label: "定妆",
      assetId: "a1",
      assetUrl: "/a1.png",
      isDefault: true,
      createdAt: "",
    },
  ],
} as unknown as Character;

const nodes = [
  {
    id: "img1",
    type: "image",
    position: { x: 0, y: 0 },
    data: { label: "雨夜首帧", assetUrl: "/frame.png" },
  },
  {
    id: "ch1",
    type: "character",
    position: { x: 0, y: 0 },
    data: { characterId: "c1" },
  },
  {
    id: "shot1",
    type: "shot",
    position: { x: 0, y: 0 },
    data: { shotId: "s1" },
  },
] as StoryFlowNode[];

describe("listShotLinkedImages", () => {
  it("lists first-frame images before character refs", () => {
    const items = listShotLinkedImages(
      "shot1",
      nodes,
      [
        { source: "ch1", target: "shot1" },
        { source: "img1", target: "shot1" },
      ],
      new Map([["c1", character]])
    );
    expect(items.map((item) => item.role)).toEqual(["firstFrame", "characterRef"]);
    expect(items[0]?.label).toBe("雨夜首帧");
    expect(items[1]?.label).toBe("林夏 · 定妆");
    expect(items[1]?.nodeId).toBe("ch1");
  });
});
