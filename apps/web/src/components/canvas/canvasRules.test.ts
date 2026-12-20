import { describe, expect, it } from "bun:test";
import { inferShotMode, isValidStoryloomConnection } from "./canvasRules";

const nodes = [
  { id: "c1", type: "character" },
  { id: "i1", type: "image" },
  { id: "s1", type: "shot" },
  { id: "v1", type: "video" },
];

describe("isValidStoryloomConnection", () => {
  it("allows character->shot, image->shot, and shot->video", () => {
    expect(
      isValidStoryloomConnection({ source: "c1", target: "s1" }, nodes, [])
    ).toBe(true);
    expect(
      isValidStoryloomConnection({ source: "i1", target: "s1" }, nodes, [])
    ).toBe(true);
    expect(
      isValidStoryloomConnection({ source: "s1", target: "v1" }, nodes, [])
    ).toBe(true);
  });

  it("rejects disallowed pairs, self-loops, and duplicates", () => {
    expect(
      isValidStoryloomConnection({ source: "c1", target: "v1" }, nodes, [])
    ).toBe(false);
    expect(
      isValidStoryloomConnection({ source: "i1", target: "v1" }, nodes, [])
    ).toBe(false);
    expect(
      isValidStoryloomConnection({ source: "v1", target: "s1" }, nodes, [])
    ).toBe(false);
    expect(
      isValidStoryloomConnection({ source: "s1", target: "s1" }, nodes, [])
    ).toBe(false);
    expect(
      isValidStoryloomConnection(
        { source: "c1", target: "s1" },
        nodes,
        [{ source: "c1", target: "s1" }]
      )
    ).toBe(false);
  });
});

describe("inferShotMode", () => {
  it("infers t2v when unconnected, ref2va with character, i2v with image", () => {
    expect(inferShotMode("s1", nodes, [])).toBe("t2v");
    expect(
      inferShotMode("s1", nodes, [{ source: "c1", target: "s1" }])
    ).toBe("ref2va");
    expect(
      inferShotMode("s1", nodes, [{ source: "i1", target: "s1" }])
    ).toBe("i2v");
    expect(
      inferShotMode("s1", nodes, [
        { source: "c1", target: "s1" },
        { source: "i1", target: "s1" },
      ])
    ).toBe("i2v");
  });
});
