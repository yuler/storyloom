import { describe, expect, it } from "bun:test";
import { moveId, promoteId } from "./reorder";

describe("moveId", () => {
  const ids = ["a", "b", "c", "d"];

  it("moves before a target", () => {
    expect(moveId(ids, "d", "b", false)).toEqual(["a", "d", "b", "c"]);
  });

  it("moves after a target", () => {
    expect(moveId(ids, "a", "c", true)).toEqual(["b", "c", "a", "d"]);
  });

  it("ignores self and unknown ids", () => {
    expect(moveId(ids, "a", "a", true)).toEqual(ids);
    expect(moveId(ids, "x", "a", true)).toEqual(ids);
    expect(moveId(ids, "a", "x", true)).toEqual(ids);
  });
});

describe("promoteId", () => {
  const ids = ["a", "b", "c", "d"];

  it("moves target to the front", () => {
    expect(promoteId(ids, "c")).toEqual(["c", "a", "b", "d"]);
    expect(promoteId(ids, "d")).toEqual(["d", "a", "b", "c"]);
  });

  it("returns original reference if already first or missing", () => {
    expect(promoteId(ids, "a")).toBe(ids);
    expect(promoteId(ids, "x")).toBe(ids);
  });
});
