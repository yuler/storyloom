import { describe, expect, it } from "bun:test";
import type { Character } from "@storyloom/shared";
import { describeNodeDefaultSource, resolveNodeImages } from "./characterRefs";

const img = (id: string, isDefault = false) => ({
  id,
  characterId: "c1",
  kind: "portrait" as const,
  label: id,
  assetId: `a_${id}`,
  isDefault,
  createdAt: "",
});

const character = {
  id: "c1",
  images: [img("i1"), img("i2", true), img("i3")],
} as unknown as Character;

describe("resolveNodeImages", () => {
  it("follows the default image when nothing is selected", () => {
    expect(resolveNodeImages(character, {}).map((i) => i.id)).toEqual(["i2"]);
  });

  it("returns the explicit selection, ignoring unknown ids", () => {
    const ids = resolveNodeImages(character, { imageIds: ["i3", "gone", "i1"] });
    expect(ids.map((i) => i.id)).toEqual(["i3", "i1"]);
  });

  it("supports the legacy single imageId", () => {
    expect(resolveNodeImages(character, { imageId: "i1" }).map((i) => i.id)).toEqual(["i1"]);
  });

  it("inherits project cast and episode styling when following default", () => {
    const projectCtx = {
      projectCast: [{ characterId: "c1", portraitImageId: "i1" }],
    };
    expect(resolveNodeImages(character, {}, projectCtx).map((i) => i.id)).toEqual(["i1"]);
    expect(describeNodeDefaultSource(character, projectCtx)).toBe("项目默认（i1）");

    const episodeCtx = {
      projectCast: [{ characterId: "c1", portraitImageId: "i1" }],
      episodeStoryboard: {
        characterStylingMap: { c1: { portraitImageId: "i3" } },
      },
    };
    expect(resolveNodeImages(character, {}, episodeCtx).map((i) => i.id)).toEqual(["i3"]);
    expect(describeNodeDefaultSource(character, episodeCtx)).toBe("本集定妆（i3）");

    // Explicit node selection still wins over episode/project defaults
    expect(
      resolveNodeImages(character, { imageIds: ["i2"] }, episodeCtx).map((i) => i.id)
    ).toEqual(["i2"]);
  });
});
