import { describe, expect, it } from "bun:test";
import {
  clampRect,
  dragRect,
  getDefaultRightRect,
  parseStoredRect,
  resizeRect,
  type PanelBounds,
} from "./floatingRect";

const BOUNDS: PanelBounds = {
  viewportWidth: 1200,
  viewportHeight: 800,
  minWidth: 280,
  minHeight: 240,
  margin: 12,
};

describe("floatingRect", () => {
  it("computes right-docked default rect", () => {
    expect(getDefaultRightRect(BOUNDS)).toEqual({
      x: 1200 - 320 - 12,
      y: 72,
      width: 320,
      height: 800 - 72 - 64,
    });
  });

  it("clamps position and dimensions inside viewport", () => {
    expect(
      clampRect({ x: -100, y: 900, width: 100, height: 1500 }, BOUNDS)
    ).toEqual({
      x: 12,
      y: 12,
      width: 280,
      height: 800 - 24,
    });
  });

  it("drags and stays within viewport bounds", () => {
    const start = { x: 800, y: 100, width: 320, height: 400 };
    expect(dragRect(start, -200, 50, BOUNDS)).toEqual({
      x: 600,
      y: 150,
      width: 320,
      height: 400,
    });
    expect(dragRect(start, 500, -300, BOUNDS)).toEqual({
      x: 1200 - 320 - 12,
      y: 12,
      width: 320,
      height: 400,
    });
  });

  it("resizes from west/north edges while anchoring opposite edge", () => {
    const start = { x: 600, y: 200, width: 320, height: 300 };
    // Expand left by 100px
    expect(resizeRect(start, "w", -100, 0, BOUNDS)).toEqual({
      x: 500,
      y: 200,
      width: 420,
      height: 300,
    });
    // Shrink past minWidth from west: right edge stays at 920
    expect(resizeRect(start, "w", 200, 0, BOUNDS)).toEqual({
      x: 640,
      y: 200,
      width: 280,
      height: 300,
    });
    // Expand north-west corner
    expect(resizeRect(start, "nw", -50, -40, BOUNDS)).toEqual({
      x: 550,
      y: 160,
      width: 370,
      height: 340,
    });
  });

  it("parses valid stored rects and rejects invalid values", () => {
    expect(
      parseStoredRect(JSON.stringify({ x: 10, y: 20, width: 300, height: 400 }))
    ).toEqual({ x: 10, y: 20, width: 300, height: 400 });
    expect(parseStoredRect("bad json")).toBeNull();
    expect(parseStoredRect(JSON.stringify({ x: 10 }))).toBeNull();
  });
});
