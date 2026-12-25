import { describe, expect, it } from "bun:test";
import {
  DEFAULT_PORTRAIT_PROMPTS,
  DEFAULT_REAL_PHOTO_PROMPTS,
  buildAllCharacterPromptsText,
  buildPortraitPromptItems,
  buildRealPhotoPromptItems,
  buildSingleRealPhotoCopyText,
  resolveCharacterPortraitPresetIds,
  resolveCharacterPortraitPrompts,
  resolveCharacterRealPhotoPrompts,
  resolveCharacterRealPhotoState,
  resolveUploadedPortraitLabel,
} from "./characterPresets";
import type { Character, CharacterImageKind } from "./schemas";

function makeCharacter(
  items: Array<{ key: string; prompt: string; kind?: CharacterImageKind; label?: string }> = [],
  images: Array<{ kind: CharacterImageKind }> = []
) {
  return {
    name: "林深",
    summary: "冷静克制的年轻侦探",
    description: "",
    images: images.map((img, i) => ({ id: `img_${i}`, kind: img.kind })),
    geminiPrompts: {
      items: items.map((i) => ({
        key: i.key,
        prompt: i.prompt,
        label: i.label ?? i.key,
        kind: i.kind ?? "portrait",
      })),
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

  it("copies real photo + avatar + checked portraits when no real photo is uploaded", () => {
    const text = buildAllCharacterPromptsText(makeCharacter());
    expect(text).toContain("共 8 张图片");
    expect(text).toContain("先生成真实照片确立该角色的长相");
    expect(text).toContain("1. 【真实照片 1 · 正面半身生活照】");
    expect(text).toContain("2. 【真实照片 2 · 四分之三侧面生活照】");
    expect(text).toContain("3. 【真实照片 3 · 自然全身照】");
    expect(text).toContain("4. 【Q 版头像】");
    expect(text).toContain("参考上方生成的真实照片和角色基本信息");
    expect(text).not.toContain("参考我附上的真实照片");
    expect(text).toContain("【人物定妆照 4 · 3D 皮克斯】");
  });

  it("copies only avatar + checked portraits when real photos already exist", () => {
    const text = buildAllCharacterPromptsText(
      makeCharacter([], [{ kind: "real" }])
    );
    expect(text).toContain("共 5 张图片");
    expect(text).toContain("请参考我附上的角色真实照片和上方角色基本信息");
    expect(text).not.toContain("【真实照片 1");
    expect(text).toContain("1. 【Q 版头像】");
    expect(text).toContain("【人物定妆照 4 · 3D 皮克斯】");
  });

  it("auto-labels uploaded portraits from unused checked styles", () => {
    const character = makeCharacter();
    expect(
      resolveUploadedPortraitLabel({
        character,
        existingPortraitLabels: [],
        incomingLabel: "Gemini #02",
        fallbackLabel: "人物定妆照",
      })
    ).toBe("真人写实");

    // Backfills a deleted style in the middle
    expect(
      resolveUploadedPortraitLabel({
        character,
        existingPortraitLabels: ["真人写实", "Q 版", "3D 皮克斯"],
        incomingLabel: "Gemini #06",
        fallbackLabel: "人物定妆照",
      })
    ).toBe("日系赛璐璐");

    // Falls back to incoming label or fallbackLabel once all checked styles are used
    const allUsed = ["真人写实", "日系赛璐璐", "Q 版", "3D 皮克斯"];
    expect(
      resolveUploadedPortraitLabel({
        character,
        existingPortraitLabels: allUsed,
        incomingLabel: "Gemini #06",
        fallbackLabel: "人物定妆照",
      })
    ).toBe("Gemini #06");
    expect(
      resolveUploadedPortraitLabel({
        character,
        existingPortraitLabels: allUsed,
        incomingLabel: "",
        fallbackLabel: "人物定妆照",
      })
    ).toBe("人物定妆照");

    // Keeps explicit custom labels intact
    expect(
      resolveUploadedPortraitLabel({
        character,
        existingPortraitLabels: [],
        incomingLabel: "战损版",
        fallbackLabel: "人物定妆照",
      })
    ).toBe("战损版");

    // Respects a checked subset
    const subset = makeCharacter([
      { key: "portrait_cel", prompt: "x" },
      { key: "portrait_pixar", prompt: "x" },
    ]);
    expect(
      resolveUploadedPortraitLabel({
        character: subset,
        existingPortraitLabels: ["日系赛璐璐"],
        incomingLabel: "",
        fallbackLabel: "人物定妆照",
      })
    ).toBe("3D 皮克斯");
  });
});

describe("character real photo presets", () => {
  it("defaults to all 3 real photo presets", () => {
    expect(DEFAULT_REAL_PHOTO_PROMPTS.map((p) => p.label)).toEqual([
      "真实照片 · 正面半身生活照",
      "真实照片 · 四分之三侧面生活照",
      "真实照片 · 自然全身照",
    ]);
    const state = resolveCharacterRealPhotoState(makeCharacter());
    expect(state.isCustom).toBe(false);
    expect(state.selectedPresetIds).toEqual(["front", "side", "full"]);
    expect(state.items).toEqual([...DEFAULT_REAL_PHOTO_PROMPTS]);
  });

  it("restores checked real photo presets in preset order", () => {
    const character = makeCharacter([
      { key: "real_full", kind: "real", prompt: "stale" },
      { key: "real_front", kind: "real", prompt: "stale" },
    ]);
    const state = resolveCharacterRealPhotoState(character);
    expect(state.isCustom).toBe(false);
    expect(state.selectedPresetIds).toEqual(["front", "full"]);
    expect(state.items).toEqual(buildRealPhotoPromptItems(["front", "full"]));
  });

  it("prioritizes custom CLI/Agent real photo prompts over built-in presets", () => {
    const character = makeCharacter([
      {
        key: "real",
        kind: "real",
        label: "剧本定制真实照",
        prompt: "雨夜霓虹街头的年轻侦探抓拍，3:4 竖版。",
      },
    ]);
    const state = resolveCharacterRealPhotoState(character);
    expect(state.isCustom).toBe(true);
    expect(resolveCharacterRealPhotoPrompts(character)).toHaveLength(1);
    expect(state.items[0].prompt).toBe("雨夜霓虹街头的年轻侦探抓拍，3:4 竖版。");

    const allText = buildAllCharacterPromptsText(character);
    expect(allText).toContain("1. 【真实照片 1 · 剧本定制真实照】");
    expect(allText).toContain("雨夜霓虹街头的年轻侦探抓拍，3:4 竖版。");
  });

  it("prepends character profile when copying a single real photo prompt", () => {
    const text = buildSingleRealPhotoCopyText(
      makeCharacter(),
      "生成一张正面生活照。"
    );
    expect(text).toContain("【角色基本信息】");
    expect(text).toContain("角色：林深");
    expect(text).toContain("简介：冷静克制的年轻侦探");
    expect(text).toContain("生成一张正面生活照。");
  });
});
