import { describe, expect, it } from "bun:test";
import {
  ASPECT_RATIO_PRESETS,
  describeAspectRatio,
  isAspectRatioMismatch,
  matchAspectRatioPreset,
} from "./aspectRatio";
import { buildGeminiSingleProjectAssetPrompt } from "./projectAsset";
import { buildGeminiShotCopy } from "./storyboard";

describe("aspectRatio", () => {
  it("snaps 32-aligned 960x544 and 544x960 to 16:9 and 9:16", () => {
    const landscape = describeAspectRatio(960, 544);
    expect(landscape.label).toBe("16:9");
    expect(landscape.orientation).toBe("landscape");
    expect(landscape.promptLabel).toBe("16:9 横屏");

    const portrait = describeAspectRatio(544, 960);
    expect(portrait.label).toBe("9:16");
    expect(portrait.orientation).toBe("portrait");
    expect(portrait.promptLabel).toBe("9:16 竖屏");
  });

  it("handles standard ratios 4:3, 3:4, 1:1 and custom ratios", () => {
    expect(describeAspectRatio(832, 624).label).toBe("4:3");
    expect(describeAspectRatio(624, 832).label).toBe("3:4");
    expect(describeAspectRatio(704, 704).label).toBe("1:1");
    expect(describeAspectRatio(704, 704).promptLabel).toBe("1:1 方形");
    expect(describeAspectRatio(1000, 600).label).toBe("5:3");
    expect(describeAspectRatio(1650, 1000).label).toBe("1.65:1");
  });

  it("falls back to default video dimensions when invalid", () => {
    expect(describeAspectRatio(undefined, undefined).label).toBe("16:9");
    expect(describeAspectRatio(0, 0).label).toBe("16:9");
  });

  it("detects aspect ratio mismatches beyond tolerance", () => {
    expect(isAspectRatioMismatch(1080, 1920, 544, 960)).toBe(false);
    expect(isAspectRatioMismatch(1920, 1080, 544, 960)).toBe(true);
    expect(isAspectRatioMismatch(800, 600, 544, 960)).toBe(true);
  });

  it("matches presets by exact dimensions or snapped ratio", () => {
    expect(matchAspectRatioPreset(544, 960)?.label).toBe("9:16");
    expect(matchAspectRatioPreset(1080, 1920)?.label).toBe("9:16");
    expect(
      ASPECT_RATIO_PRESETS.every(
        (p) => p.width % 16 === 0 && p.height % 16 === 0
      )
    ).toBe(true);
  });

  it("uses dynamic portrait ratio in Gemini shot and project asset prompts", () => {
    const shotPrompt = buildGeminiShotCopy(
      {
        id: "sh_1",
        order: 1,
        title: "工位惊呆",
        durationSec: 4,
        mode: "i2v",
        characterIds: [],
        imagePrompt: "办公室工位特写",
        videoPrompt: "镜头推进",
        subtitle: "",
      },
      new Map(),
      undefined,
      undefined,
      undefined,
      { aspectRatio: { width: 544, height: 960 } }
    );
    expect(shotPrompt).toContain("9:16 竖屏");
    expect(shotPrompt).toContain("顶满 9:16 四条边缘");
    expect(shotPrompt).not.toContain("16:9");

    const assetPrompt = buildGeminiSingleProjectAssetPrompt(
      {
        id: "pas_1",
        kind: "scene",
        name: "开放办公室",
        description: "现代格子间",
        imagePrompt: "现代科技公司开放办公室",
      },
      undefined,
      undefined,
      { width: 544, height: 960 }
    );
    expect(assetPrompt).toContain("9:16 竖屏");
    expect(assetPrompt).toContain("1 张 9:16 满画幅高清图");
    expect(assetPrompt).not.toContain("16:9");
  });
});
