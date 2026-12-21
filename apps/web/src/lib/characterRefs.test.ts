import { describe, expect, it } from "bun:test";
import type { Character } from "@storyloom/shared";
import { resolveNodeImages } from "./characterRefs";

const img = (id: string, isDefault = false) => ({
  id,
  characterId: "c1",
  kind: "reference" as const,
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
});
