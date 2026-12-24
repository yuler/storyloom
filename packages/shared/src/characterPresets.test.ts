import { describe, expect, it } from "bun:test";
import {
  DEFAULT_PORTRAIT_PROMPTS,
  buildAllCharacterPromptsText,
  buildPortraitPromptItems,
  resolveCharacterPortraitPresetIds,
  resolveCharacterPortraitPrompts,
} from "./characterPresets";
import type { Character } from "./schemas";

function makeCharacter(items: Array<{ key: string; prompt: string }> = []) {
  return {
    name: "林深",
    summary: "",
    description: "",
    geminiPrompts: {
      items: items.map((i) => ({ ...i, label: i.key, kind: "portrait" })),
    },
  } as unknown as Character;
}

describe("character portrait presets", () => {
  it("defaults to all 4 distinct styles without watercolor", () => {
    const labels = DEFAULT_PORTRAIT_PROMPTS.map((p) => p.label);
    expect(labels).toEqual([
      "定妆照 · 真人写实",
      "定妆照 · 日系赛璐璐",
      "定妆照 · Q 版",
      "定妆照 · 3D 皮克斯",
    ]);
  });

  it("falls back to all 4 for legacy free-text prompts", () => {
    const character = makeCharacter([
      { key: "portrait_1", prompt: "Live2D 设定稿" },
      { key: "portrait_2", prompt: "水彩插画风" },
    ]);
    expect(resolveCharacterPortraitPrompts(character)).toEqual([
      ...DEFAULT_PORTRAIT_PROMPTS,
    ]);
  });

  it("restores the checked subset in preset order with latest text", () => {
    const character = makeCharacter([
      { key: "portrait_pixar", prompt: "stale" },
      { key: "portrait_realistic", prompt: "stale" },
    ]);
    expect(resolveCharacterPortraitPresetIds(character)).toEqual([
      "realistic",
      "pixar",
    ]);
    expect(resolveCharacterPortraitPrompts(character)).toEqual(
      buildPortraitPromptItems(["realistic", "pixar"])
    );
  });

  it("copies avatar + checked portraits in one go", () => {
    const text = buildAllCharacterPromptsText(makeCharacter());
    expect(text).toContain("共 5 张图片");
    expect(text).toContain("【人物定妆照 4 · 3D 皮克斯】");
  });
});
