import { describe, expect, test } from "bun:test";
import { checkGeminiSelectorsHealth } from "../src/lib/geminiSelectors.ts";
import {
  buildCharacterPatchPrompt,
  buildProjectAssetPatchPrompt,
  extractCharacterPatchSlots,
  extractProjectAssetPatchSlots,
  resolveCharacterRefCandidates,
  resolveProjectAssetRefCandidates,
} from "../src/lib/patchEntityData.ts";
import type {
  StoryloomCharacter,
  StoryloomProject,
  StoryloomProjectAsset,
} from "../src/lib/types.ts";

const API_URL = "http://127.0.0.1:17321";

const SAMPLE_PROJECT: StoryloomProject = {
  id: "proj_1",
  name: "深夜修补铺",
  stylePrefix: "电影感暖调实拍风",
  styleSuffix: "胶片颗粒质感",
  defaults: { width: 720, height: 1280 },
};

describe("project asset patch slots & prompts", () => {
  const assets: StoryloomProjectAsset[] = [
    {
      id: "pas_1",
      projectId: "proj_1",
      kind: "scene",
      name: "修补铺内景",
      description: "堆满旧钟表和木工台的小店",
      imagePrompt: "深夜安静的旧修补铺内景，暖黄台灯照亮木工台",
      images: [
        { id: "pimg_1", isDefault: true, assetUrl: "/api/assets/ast_1/file" },
      ],
    },
    {
      id: "pas_2",
      projectId: "proj_1",
      kind: "prop",
      name: "裂纹怀表",
      description: "表面有细小裂纹的黄铜怀表",
      imagePrompt: "",
      images: [],
    },
  ];

  test("extracts slots with imagePrompt and falls back to name + description when empty", () => {
    const slots = extractProjectAssetPatchSlots({
      projectAssets: assets,
      apiUrl: API_URL,
    });
    expect(slots).toHaveLength(2);
    expect(slots[0]!.slotKind).toBe("project_asset");
    expect(slots[0]!.label).toBe("[场景] 修补铺内景");
    expect(slots[0]!.hasImage).toBe(true);
    expect(slots[0]!.assetUrl).toBe(`${API_URL}/api/assets/ast_1/file`);
    expect(slots[0]!.prompt).toBe("深夜安静的旧修补铺内景，暖黄台灯照亮木工台");

    expect(slots[1]!.label).toBe("[道具] 裂纹怀表");
    expect(slots[1]!.hasImage).toBe(false);
    expect(slots[1]!.prompt).toContain("道具：裂纹怀表");
    expect(slots[1]!.prompt).toContain("黄铜怀表");
  });

  test("wraps project style, aspect ratio, and no-text rules in prompt", () => {
    const slots = extractProjectAssetPatchSlots({
      projectAssets: assets,
      apiUrl: API_URL,
    });
    const refs = resolveProjectAssetRefCandidates({ targetSlots: [slots[0]!] });
    expect(refs).toHaveLength(1);
    expect(refs[0]!.kind).toBe("current_image");
    expect(refs[0]!.defaultSelected).toBe(false);

    const prompt = buildProjectAssetPatchPrompt({
      slots: [slots[0]!],
      selectedRefs: [],
      project: SAMPLE_PROJECT,
      refineNote: "台灯灯光更柔和",
    });
    expect(prompt).toContain("电影感暖调实拍风，胶片颗粒质感");
    expect(prompt).toContain("9:16");
    expect(prompt).toContain("台灯灯光更柔和");
    expect(prompt).toContain("不要出现任何文字");

    const editPrompt = buildProjectAssetPatchPrompt({
      slots: [slots[0]!],
      selectedRefs: refs,
      project: SAMPLE_PROJECT,
      refineNote: "把钟表换到左侧",
    });
    expect(editPrompt).toContain("当前旧图");
    expect(editPrompt).toContain("把钟表换到左侧");
  });
});

describe("character patch slots, face-lock refs & prompts", () => {
  const pureAiChar: StoryloomCharacter = {
    id: "char_1",
    name: "林默",
    summary: "沉默寡言的修补师",
    description: "30岁男性，穿深灰工装围裙，戴细框眼镜",
    images: [],
  };

  const charWithPhotos: StoryloomCharacter = {
    ...pureAiChar,
    images: [
      {
        id: "img_r1",
        kind: "real",
        label: "正面半身生活照",
        assetId: "ast_r1",
        assetUrl: "/api/assets/ast_r1/file",
      },
      {
        id: "img_av",
        kind: "avatar",
        label: "Q 版头像",
        assetId: "ast_av",
        assetUrl: "/api/assets/ast_av/file",
      },
      {
        id: "img_p_cel",
        kind: "portrait",
        label: "日系赛璐璐",
        assetId: "ast_p_cel",
        assetUrl: "/api/assets/ast_p_cel/file",
      },
    ],
  };

  test("extracts 3 real + 1 avatar + 4 portrait slots and matches existing images by label", () => {
    const slots = extractCharacterPatchSlots({
      character: charWithPhotos,
      apiUrl: API_URL,
    });
    expect(slots).toHaveLength(8);
    expect(slots.filter((s) => s.characterImageKind === "real")).toHaveLength(3);
    expect(slots.filter((s) => s.characterImageKind === "avatar")).toHaveLength(1);
    expect(slots.filter((s) => s.characterImageKind === "portrait")).toHaveLength(4);

    // Matched front real photo
    expect(slots[0]!.hasImage).toBe(true);
    expect(slots[0]!.characterImageId).toBe("img_r1");
    expect(slots[1]!.hasImage).toBe(false);

    // Matched avatar
    const avatarSlot = slots.find((s) => s.characterImageKind === "avatar")!;
    expect(avatarSlot.hasImage).toBe(true);
    expect(avatarSlot.characterImageId).toBe("img_av");

    // Matched cel portrait by label, leaving realistic portrait empty
    const realisticSlot = slots.find((s) => s.label.includes("真人写实"))!;
    const celSlot = slots.find((s) => s.label.includes("日系赛璐璐"))!;
    expect(realisticSlot.hasImage).toBe(false);
    expect(celSlot.hasImage).toBe(true);
    expect(celSlot.characterImageId).toBe("img_p_cel");
  });

  test("auto-selects fresh front real photo as face-lock ref for subsequent slots", () => {
    const slots = extractCharacterPatchSlots({
      character: pureAiChar,
      apiUrl: API_URL,
    });

    // First real photo: no ref selected by default
    const firstRefs = resolveCharacterRefCandidates({
      targetSlots: [slots[0]!],
      character: pureAiChar,
      apiUrl: API_URL,
    });
    expect(firstRefs).toHaveLength(0);

    // Side real photo after front photo was generated: fresh front photo auto-selected
    const sideRefs = resolveCharacterRefCandidates({
      targetSlots: [slots[1]!],
      character: pureAiChar,
      apiUrl: API_URL,
      freshRealPhotoUrl: `${API_URL}/api/assets/ast_fresh/file`,
    });
    expect(sideRefs).toHaveLength(1);
    expect(sideRefs[0]!.defaultSelected).toBe(true);
    expect(sideRefs[0]!.assetUrl).toBe(`${API_URL}/api/assets/ast_fresh/file`);

    const prompt = buildCharacterPatchPrompt({
      slots: [slots[4]!], // portrait
      selectedRefs: sideRefs,
      character: pureAiChar,
    });
    expect(prompt).toContain("【角色基本信息】");
    expect(prompt).toContain("角色：林默");
    expect(prompt).toContain("严格锁定人物脸型、五官");
  });
});

describe("Gemini selector health check (React/StyleX DOM)", () => {
  test("reports healthy when React textbox lives inside a form without legacy Angular tags", () => {
    const editorMock = {
      closest: (sel: string) => (sel === "form" ? {} : null),
    };
    const health = checkGeminiSelectorsHealth({
      querySelector: (selector) =>
        selector === "div[role='textbox'][contenteditable='true']"
          ? editorMock
          : null,
    });
    expect(health.ok).toBe(true);
    expect(health.editorFound).toBe(true);
    expect(health.composerAreaFound).toBe(true);
    expect(health.warnings).toEqual([]);
  });

  test("reports healthy when React textbox and send button exist without legacy Angular tags", () => {
    const health = checkGeminiSelectorsHealth({
      querySelector: (selector) =>
        selector === "div[role='textbox'][contenteditable='true']" ||
        selector === "button[aria-label*='Send']"
          ? {}
          : null,
    });
    expect(health.ok).toBe(true);
    expect(health.composerAreaFound).toBe(true);
  });
});
