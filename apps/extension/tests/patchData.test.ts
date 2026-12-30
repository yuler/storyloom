import { describe, expect, test } from "bun:test";
import {
  buildGeminiPatchPrompt,
  extractEpisodeKeyframeSlots,
  resolveReferenceCandidates,
  selectLatestGeneratedImages,
} from "../src/lib/patchData.ts";
import type {
  ScanResult,
  StoryloomCharacter,
  StoryloomEpisodeDetail,
  StoryloomProject,
  StoryloomProjectAsset,
} from "../src/lib/types.ts";

const API_URL = "http://127.0.0.1:17321";

const CHARACTERS: StoryloomCharacter[] = [
  {
    id: "chr_lin",
    name: "小林",
    images: [
      { id: "img_lin_av", kind: "avatar", assetUrl: "/api/assets/lin_av/file" },
      { id: "img_lin_p1", kind: "portrait", label: "正面定妆", isDefault: true, assetUrl: "/api/assets/lin_p1/file" },
      { id: "img_lin_p2", kind: "portrait", label: "侧面定妆", assetUrl: "/api/assets/lin_p2/file" },
    ],
  },
  {
    id: "chr_bot",
    name: "阿智",
    images: [
      { id: "img_bot_av", kind: "avatar", assetUrl: "/api/assets/bot_av/file" },
      { id: "img_bot_p1", kind: "portrait", label: "主定妆", assetUrl: "/api/assets/bot_p1/file" },
    ],
  },
];

const PROJECT: StoryloomProject = {
  id: "prj_1",
  name: "AI打工人",
  cast: [
    { characterId: "chr_lin", portraitImageId: "img_lin_p1" },
    { characterId: "chr_bot", portraitImageId: "img_bot_p1" },
  ],
};

const PROJECT_ASSETS: StoryloomProjectAsset[] = [
  {
    id: "pas_office",
    projectId: "prj_1",
    kind: "scene",
    name: "开放式办公区",
    images: [{ id: "pai_1", isDefault: true, assetUrl: "/api/assets/office/file" }],
  },
];

describe("extractEpisodeKeyframeSlots", () => {
  test("extracts shots with canvas images, firstFrameAssetUrl, and inferred characters", () => {
    const episode: StoryloomEpisodeDetail = {
      id: "ep_1",
      name: "EP01",
      canvas: {
        nodes: [
          { id: "n_shot1", type: "shot", data: { shotId: "sht_1" } },
          { id: "n_img1", type: "image", data: { assetId: "ast_first" } },
          { id: "n_img2", type: "image", data: { assetId: "ast_mid" } },
        ],
        edges: [
          { source: "n_img1", target: "n_shot1", data: { frameRole: "first" } },
          { source: "n_img2", target: "n_shot1", data: { frameRole: "middle" } },
        ],
      },
      shots: [
        {
          id: "sht_1",
          name: "镜 11：如厕数据暴击",
          mode: "i2v",
          sortOrder: 0,
          projectAssetIds: ["pas_office"],
          keyframePrompts: [
            { role: "first", prompt: "办公室中景，阿智和小林对坐。" },
            { role: "middle", position: 50, prompt: "阿智屏幕弹出柱状图，小林惊呆。" },
          ],
        },
      ],
    };

    const slots = extractEpisodeKeyframeSlots({
      episode,
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });

    expect(slots).toHaveLength(2);
    expect(slots[0]!.key).toBe("sht:sht_1");
    expect(slots[0]!.assetUrl).toBe(`${API_URL}/api/assets/ast_first/file`);
    expect(slots[0]!.firstFrameAssetUrl).toBeUndefined();
    expect(slots[0]!.characterIds).toEqual(["chr_lin", "chr_bot"]);
    expect(slots[0]!.projectAssetIds).toEqual(["pas_office"]);

    expect(slots[1]!.key).toBe("sht:sht_1::middle");
    expect(slots[1]!.firstFrameAssetUrl).toBe(`${API_URL}/api/assets/ast_first/file`);
    expect(slots[1]!.assetUrl).toBe(`${API_URL}/api/assets/ast_mid/file`);
  });
});

describe("resolveReferenceCandidates & buildGeminiPatchPrompt", () => {
  test("selects 1 primary portrait per character, default project asset, and optional first/current toggles", () => {
    const slots = extractEpisodeKeyframeSlots({
      episode: {
        id: "ep_1",
        name: "EP01",
        canvas: {
          nodes: [
            { id: "n_shot1", type: "shot", data: { shotId: "sht_1" } },
            { id: "n_img1", type: "image", data: { assetId: "ast_first" } },
            { id: "n_img2", type: "image", data: { assetId: "ast_mid" } },
          ],
          edges: [
            { source: "n_img1", target: "n_shot1", data: { frameRole: "first" } },
            { source: "n_img2", target: "n_shot1", data: { frameRole: "middle" } },
          ],
        },
        shots: [
          {
            id: "sht_1",
            name: "镜 11",
            mode: "i2v",
            projectAssetIds: ["pas_office"],
            keyframePrompts: [
              { role: "first", prompt: "小林与阿智坐着。" },
              { role: "middle", position: 50, prompt: "阿智播报数据，小林发愣。" },
            ],
          },
        ],
      },
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });

    const middleSlot = slots[1]!;
    const refs = resolveReferenceCandidates({
      targetSlots: [middleSlot],
      characters: CHARACTERS,
      projectAssets: PROJECT_ASSETS,
      project: PROJECT,
      apiUrl: API_URL,
    });

    // Under the two-step workflow, character/scene/prop refs default to OFF (fed in Step 1),
    // while same-shot first_frame defaults to ON for single-shot middle/last slots so Gemini locks 图1.
    expect(refs.filter((r) => r.defaultSelected).map((r) => r.kind)).toEqual([
      "first_frame",
    ]);
    expect(refs[0]?.kind).toBe("first_frame");
    expect(refs[0]?.label).toBe("同镜首帧");
    expect(refs.some((r) => r.isSecondary)).toBe(true);
    expect(
      refs.some((r) => r.kind === "project_asset" && r.label === "场景·开放式办公区"),
    ).toBe(true);
    expect(refs.some((r) => r.kind === "current_image")).toBe(true);

    // Manual rescue: when the user explicitly opts in first_frame + character portraits
    const manualRescueRefs = refs.filter(
      (r) =>
        r.kind === "first_frame" ||
        (r.kind === "character" && !r.isSecondary),
    );
    expect(manualRescueRefs.map((r) => r.label)).toEqual([
      "同镜首帧",
      "角色·小林",
      "角色·阿智",
    ]);

    const followupPrompt = buildGeminiPatchPrompt({
      slots: [middleSlot],
      selectedRefs: manualRescueRefs,
    });
    expect(followupPrompt).toContain("图1：同镜首帧（主底图：严格锁定同一机位轴线、透视关系与背景布局）");
    expect(followupPrompt).toContain("请严格以图1（同镜首帧）为构图、机位轴线、透视与背景布局底图做局部演进");

    const currentRef = refs.find((r) => r.kind === "current_image")!;
    const prompt = buildGeminiPatchPrompt({
      slots: [middleSlot],
      selectedRefs: [...manualRescueRefs, currentRef],
      refineNote: "给阿智加上黑框眼镜，保持两人坐姿",
    });

    expect(prompt).toContain("【附件参考图说明】");
    expect(prompt).toContain("图4：当前旧图（待局部修改的原图）");
    expect(prompt).toContain("给阿智加上黑框眼镜，保持两人坐姿");
    expect(prompt).toContain("阿智播报数据，小林发愣。");
  });

  test("skips chained shot first frame and inherits previous shot anchor", () => {
    const slots = extractEpisodeKeyframeSlots({
      episode: {
        id: "ep_chain",
        name: "EP Chain",
        storyboard: {
          shots: [
            {
              id: "sb_1",
              order: 1,
              title: "起势",
              mode: "i2v",
              characterIds: ["char_lin"],
              keyframes: [
                { role: "first", prompt: "镜1首帧", assetUrl: "/api/assets/f1/file" },
                { role: "last", prompt: "镜1尾帧", assetUrl: "/api/assets/l1/file" },
              ],
            },
            {
              id: "sb_2",
              order: 2,
              title: "接力段",
              mode: "i2v",
              continueFromPrev: true,
              characterIds: ["char_lin"],
              keyframes: [
                { role: "first", prompt: "镜2首帧应跳过" },
                { role: "last", prompt: "镜2尾帧" },
              ],
            },
          ],
        },
      },
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });

    expect(slots.map((s) => s.key)).toEqual(["sb:sb_1", "sb:sb_1::last", "sb:sb_2::last"]);
    const chainedLast = slots[2]!;
    expect(chainedLast.firstFrameAssetUrl).toBe(`${API_URL}/api/assets/l1/file`);
    expect(chainedLast.anchorShotGroupKey).toBe("sb:sb_1");
  });

  test("defaults first_frame ON for same-shot multi-frame batch and OFF for cross-shot batch", () => {
    const slots = extractEpisodeKeyframeSlots({
      episode: {
        id: "ep_batch_refs",
        name: "EP Batch",
        storyboard: {
          shots: [
            {
              id: "sb_1",
              order: 1,
              title: "镜1",
              mode: "i2v",
              keyframes: [
                { role: "first", prompt: "镜1首", assetUrl: "/api/assets/s1f/file" },
                { role: "middle", position: 50, prompt: "镜1中" },
                { role: "last", prompt: "镜1尾" },
              ],
            },
            {
              id: "sb_2",
              order: 2,
              title: "镜2",
              mode: "i2v",
              keyframes: [
                { role: "first", prompt: "镜2首", assetUrl: "/api/assets/s2f/file" },
                { role: "last", prompt: "镜2尾" },
              ],
            },
          ],
        },
      },
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });

    const s1Mid = slots[1]!;
    const s1Last = slots[2]!;
    const s2Last = slots[4]!;

    // Same-shot middle + last share one anchor -> defaultSelected ON
    const sameShotRefs = resolveReferenceCandidates({
      targetSlots: [s1Mid, s1Last],
      characters: CHARACTERS,
      projectAssets: PROJECT_ASSETS,
      project: PROJECT,
      apiUrl: API_URL,
    });
    expect(sameShotRefs.filter((r) => r.defaultSelected).map((r) => r.kind)).toEqual([
      "first_frame",
    ]);

    // Cross-shot last + last -> defaultSelected OFF
    const crossShotRefs = resolveReferenceCandidates({
      targetSlots: [s1Last, s2Last],
      characters: CHARACTERS,
      projectAssets: PROJECT_ASSETS,
      project: PROJECT,
      apiUrl: API_URL,
    });
    expect(crossShotRefs.filter((r) => r.defaultSelected)).toEqual([]);
  });

  test("builds ordered multi-frame batch prompt", () => {
    const slots = extractEpisodeKeyframeSlots({
      episode: {
        id: "ep_1",
        name: "EP01",
        shots: [
          { id: "sht_1", name: "镜 1", mode: "i2v", imagePrompt: "画面一" },
          { id: "sht_2", name: "镜 2", mode: "i2v", imagePrompt: "画面二" },
        ],
      },
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });

    const prompt = buildGeminiPatchPrompt({
      slots,
      selectedRefs: [],
      refineNote: "统一戴黑框眼镜",
    });
    expect(prompt).toContain("共 2 张独立关键帧图片");
    expect(prompt).toContain("【本批统一微调要求】统一戴黑框眼镜");
    expect(prompt).toContain("第 1 张（镜 1）：");
    expect(prompt).toContain("第 2 张（镜 2）：");
  });
});

describe("selectLatestGeneratedImages", () => {
  const scan: ScanResult = {
    chatTitle: "Test",
    chatId: "c1",
    pageUrl: "https://gemini.google.com/app/c1",
    images: [
      { index: 1, originalUrl: "https://lh3.googleusercontent.com/a=s512", fullResUrl: "https://lh3.googleusercontent.com/a=s0", alt: "", turnIndex: 1 },
      { index: 2, originalUrl: "https://lh3.googleusercontent.com/b=s512", fullResUrl: "https://lh3.googleusercontent.com/b=s0", alt: "", turnIndex: 2 },
      { index: 3, originalUrl: "https://lh3.googleusercontent.com/c=s512", fullResUrl: "https://lh3.googleusercontent.com/c=s0", alt: "", turnIndex: 2 },
    ],
  };

  test("prefers diff against baseline keys when new images appear", () => {
    const baseline = new Set(["https://lh3.googleusercontent.com/a", "https://lh3.googleusercontent.com/b"]);
    const res = selectLatestGeneratedImages({ scan, baselineKeys: baseline, expectedCount: 1 });
    expect(res.source).toBe("diff");
    expect(res.images.map((i) => i.index)).toEqual([3]);
  });

  test("falls back to latest turnIndex when no baseline provided", () => {
    const res = selectLatestGeneratedImages({ scan, baselineKeys: null, expectedCount: 1 });
    expect(res.source).toBe("latest_turn");
    expect(res.images.map((i) => i.index)).toEqual([2, 3]);
  });
});
