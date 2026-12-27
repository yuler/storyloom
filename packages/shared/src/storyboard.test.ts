import { describe, expect, it } from "bun:test";
import { resolveCharacterStyling } from "./character";
import {
  alignH3Frames,
  alignH3FramesUp,
  buildGeminiShotCopy,
  buildGeminiStoryboardCopyAll,
  computeMinDialogueDurationSec,
  countSpokenChars,
  durationSecToFrames,
  durationSecToH3Frames,
  pickStoryboardCharacterImage,
  resolveEpisodeGeminiRefs,
  resolveStoryboardCharacterRefs,
  sortNamedItemsNaturally,
} from "./storyboard";
import { buildStoryboardCanvasSync } from "./storyboardCanvas";
import type { CanvasEdge, CanvasNode, CharacterImage, EpisodeStoryboard } from "./schemas";

function makeImg(
  id: string,
  characterId: string,
  kind: CharacterImage["kind"],
  isDefault = false
): CharacterImage {
  return {
    id,
    characterId,
    kind,
    label: kind,
    assetId: `ast_${id}`,
    assetUrl: `/api/assets/ast_${id}/file`,
    isDefault,
    createdAt: "2026-12-21T00:00:00.000Z",
  };
}

describe("storyboard helpers", () => {
  it("converts duration in seconds to frames with a minimum floor", () => {
    expect(durationSecToFrames(5, 24)).toBe(120);
    expect(durationSecToFrames(3.5, 24)).toBe(84);
    expect(durationSecToFrames(0.2, 24)).toBe(16);
  });

  it("aligns frame counts to MiniMax H3 17*k + 5 discrete grid", () => {
    expect(alignH3Frames(96)).toBe(90);
    expect(alignH3Frames(120)).toBe(124);
    expect(alignH3Frames(144)).toBe(141);
    expect(alignH3Frames(168)).toBe(175);
    expect(alignH3Frames(192)).toBe(192);
    expect(alignH3Frames(240)).toBe(243);
    expect(alignH3Frames(10)).toBe(22);
  });

  it("aligns frame counts upward and floors dialogue shot duration", () => {
    expect(alignH3FramesUp(96)).toBe(107);
    expect(alignH3FramesUp(120)).toBe(124);
    expect(durationSecToH3Frames(4, 24)).toBe(107);
    expect(durationSecToH3Frames(5, 24)).toBe(124);
    expect(durationSecToH3Frames(8, 24)).toBe(192);
    expect(durationSecToH3Frames(10, 24)).toBe(243);

    expect(countSpokenChars("")).toBe(0);
    expect(countSpokenChars("[0.2-3.0] 我叫小林，互联网普通打工人！")).toBe(12);
    expect(computeMinDialogueDurationSec("")).toBe(0);
    expect(computeMinDialogueDurationSec("等等！我可没给你开权限啊！")).toBe(5);
    expect(
      computeMinDialogueDurationSec("我叫小林，互联网普通打工人，这事得从五点四十五说起。")
    ).toBe(8);
    expect(
      computeMinDialogueDurationSec(
        "周三发呆两小时，已提炼为独立主导组织架构静默推演。我那是午饭吃撑犯困！什么静默推演啊！"
      )
    ).toBe(10);
  });

  it("sorts named items naturally by numeric order", () => {
    const items = [
      { name: "shot10.png" },
      { name: "shot2.png" },
      { name: "shot1.png" },
    ];
    expect(sortNamedItemsNaturally(items).map((i) => i.name)).toEqual([
      "shot1.png",
      "shot2.png",
      "shot10.png",
    ]);
  });

  it("picks storyboard character image with explicit -> default portrait -> first portrait -> first priority", () => {
    const realImg = makeImg("img_real", "chr_1", "real", false);
    const portrait1 = makeImg("img_p1", "chr_1", "portrait", false);
    const portrait2 = makeImg("img_p2", "chr_1", "portrait", true);

    expect(
      pickStoryboardCharacterImage(
        { images: [realImg, portrait1, portrait2] },
        "img_real"
      )?.id
    ).toBe("img_real");
    expect(
      pickStoryboardCharacterImage({ images: [realImg, portrait1, portrait2] })
        ?.id
    ).toBe("img_p2");
    expect(
      pickStoryboardCharacterImage({ images: [realImg, portrait1] })?.id
    ).toBe("img_p1");
    expect(pickStoryboardCharacterImage({ images: [realImg] })?.id).toBe(
      "img_real"
    );
    expect(pickStoryboardCharacterImage({ images: [] })).toBeNull();
  });

  it("numbers only characters with images and formats full Gemini context prompts", () => {
    const chars = new Map([
      [
        "chr_1",
        {
          id: "chr_1",
          name: "林深",
          summary: "",
          description: "冷静瘦削的年轻男侦探",
          images: [makeImg("img_1", "chr_1", "portrait", true)],
        },
      ],
      [
        "chr_2",
        {
          id: "chr_2",
          name: "路人甲",
          summary: "",
          description: "书店老板",
          images: [],
        },
      ],
      [
        "chr_3",
        {
          id: "chr_3",
          name: "苏晚",
          summary: "",
          description: "温柔短发女生",
          images: [makeImg("img_3", "chr_3", "portrait", true)],
        },
      ],
    ]);

    const storyboard: EpisodeStoryboard = {
      story: "雨夜重逢，两人在老咖啡馆解开旧误会。",
      durationSec: 10,
      shotCount: 3,
      modeStrategy: "auto",
      characterIds: ["chr_1", "chr_2", "chr_3"],
      characterImageMap: {},
      styleHint: "电影感暖色",
      updatedAt: "2026-12-21T00:00:00.000Z",
      shots: [
        {
          id: "sb_1",
          order: 1,
          title: "雨夜巷口",
          durationSec: 5,
          mode: "i2v",
          characterIds: ["chr_1", "chr_2"],
          imagePrompt: "林深撑着黑伞站在雨夜巷口，路人甲在门檐下收摊",
          videoPrompt: "林深缓缓抬头望向远方，雨滴打在伞面上",
          subtitle: "",
        },
        {
          id: "sb_2",
          order: 2,
          title: "咖啡馆门前",
          durationSec: 5,
          mode: "i2v",
          characterIds: ["chr_1", "chr_3"],
          imagePrompt: "暖黄灯光下，苏晚推开咖啡馆木门看到林深",
          videoPrompt: "苏晚微笑着走向林深，风铃清脆响起",
          subtitle: "",
        },
        {
          id: "sb_3",
          order: 3,
          title: "苏晚特写",
          durationSec: 4,
          mode: "ref2va",
          characterIds: ["chr_3"],
          imagePrompt: "",
          videoPrompt: "咖啡馆暖光特写，苏晚笑着说：<d>[Chinese] 好久不见。</d>",
          subtitle: "苏晚：好久不见。",
        },
      ],
    };

    const refs = resolveStoryboardCharacterRefs(
      storyboard.characterIds,
      chars,
      storyboard.characterImageMap
    );
    expect(refs.map((r) => [r.character.name, r.imageIndex])).toEqual([
      ["林深", 1],
      ["路人甲", null],
      ["苏晚", 2],
    ]);

    const all = buildGeminiStoryboardCopyAll(storyboard, chars, "日系动画");
    expect(all).toContain("2 张独立");
    expect(all).toContain("已自动跳过 1 个 ref2va 角色参考镜头");
    expect(all).toContain("满画幅无边框（full-bleed edge-to-edge）");
    expect(all).toContain("严禁继承参考图的纸张底纹、水彩晕染边缘");
    expect(all).not.toContain("【镜 3：苏晚特写】");
    expect(all).toContain("故事背景 / 剧情概要：\n雨夜重逢");
    expect(all).toContain("日系动画");
    expect(all).toContain("- 图 1：林深（设定：冷静瘦削的年轻男侦探）");
    expect(all).toContain("- 路人甲（暂无参考图，请按文字设定绘制；设定：书店老板）");
    expect(all).toContain("- 图 2：苏晚（设定：温柔短发女生）");
    expect(all).toContain("【镜 1：雨夜巷口】 · 建议时长 5s · 出场：林深（图 1）、路人甲");
    expect(all).toContain("【镜 2：咖啡馆门前】 · 建议时长 5s · 出场：林深（图 1）、苏晚（图 2）");

    const single = buildGeminiShotCopy(
      storyboard.shots[1],
      chars,
      "日系动画",
      storyboard.story,
      storyboard.characterImageMap
    );
    expect(single).toContain("镜 2：咖啡馆门前");
    expect(single).toContain("满画幅无边框（full-bleed edge-to-edge）");
    expect(single).toContain("严禁继承参考图的纸张底纹、水彩晕染边缘");
    expect(single).toContain("故事背景：\n雨夜重逢");
    expect(single).toContain("- 图 1：林深");
    expect(single).toContain("- 图 2：苏晚");
    expect(single).not.toContain("路人甲");
  });

  it("resolves portrait inheritance, single-slot Gemini refs, and shot-level portrait overrides", () => {
    const avatar = { ...makeImg("img_av", "chr_1", "avatar"), label: "Q版头像" };
    const p1 = { ...makeImg("img_p1", "chr_1", "portrait", true), label: "日常休闲" };
    const p2 = { ...makeImg("img_p2", "chr_1", "portrait", false), label: "居家睡衣" };
    const p3 = { ...makeImg("img_p3", "chr_1", "portrait", false), label: "正装西装" };

    const char = {
      id: "chr_1",
      name: "原野",
      summary: "爱吐槽的程序员",
      description: "黑框眼镜，微卷短发",
      images: [avatar, p1, p2, p3],
    };

    // Inheritance: Project overrides portrait to p2; Shot overrides portrait to p3.
    const resolved = resolveCharacterStyling(char, {
      projectCast: { portraitImageId: "img_p2" },
      shotPortraitImageId: "img_p3",
    });
    expect(resolved.portraitImage?.id).toBe("img_p3");
    expect(resolved.ref2vaImage?.id).toBe("img_p3");

    const chars = new Map([["chr_1", char]]);
    const storyboard: EpisodeStoryboard = {
      story: "早上在家穿睡衣，出门换休闲装。",
      durationSec: 10,
      shotCount: 2,
      modeStrategy: "i2v",
      characterIds: ["chr_1"],
      characterImageMap: {},
      characterStylingMap: {
        chr_1: { portraitImageId: "img_p2" },
      },
      styleHint: "",
      updatedAt: "2026-12-22T00:00:00.000Z",
      shots: [
        {
          id: "sb_1",
          order: 1,
          title: "在家起床",
          durationSec: 5,
          mode: "i2v",
          characterIds: ["chr_1"],
          imagePrompt: "原野穿着睡衣在客厅打哈欠",
          videoPrompt: "原野伸懒腰",
          subtitle: "",
        },
        {
          id: "sb_2",
          order: 2,
          title: "出门上班",
          durationSec: 5,
          mode: "i2v",
          characterIds: ["chr_1"],
          characterPortraitOverrides: { chr_1: "img_p1" },
          imagePrompt: "原野换好日常休闲装走出家门",
          videoPrompt: "原野推门而出",
          subtitle: "",
        },
      ],
    };

    const gemini = resolveEpisodeGeminiRefs(storyboard, chars);
    expect(
      gemini.allSlots.map((s) => [
        s.imageIndex,
        s.role,
        s.image.id,
        Boolean(s.isShotOverride),
      ])
    ).toEqual([
      [1, "portrait", "img_p2", false],
      [2, "portrait", "img_p1", true],
    ]);

    const allPrompt = buildGeminiStoryboardCopyAll(storyboard, chars);
    expect(allPrompt).toContain("- 图 1：原野（简介：爱吐槽的程序员；设定：黑框眼镜，微卷短发）");
    expect(allPrompt).toContain("图 2：原野 单镜定妆（定妆照（日常休闲）");
    expect(allPrompt).toContain("出场：原野（图 1）");
    expect(allPrompt).toContain("出场：原野（图 2：定妆照（日常休闲））");

    // Canvas sync splits into 2 CharacterNodes (one per portrait) using ref2vaImage.
    const syncRes = buildStoryboardCanvasSync<CanvasNode, CanvasEdge>({
      mode: "replace",
      storyboard,
      pairs: [
        { plan: storyboard.shots[0], shot: { id: "sht_1" } },
        { plan: storyboard.shots[1], shot: { id: "sht_2" } },
      ],
      existingNodes: [],
      existingEdges: [],
      charactersById: chars,
    });
    const charNodes = syncRes.nodes.filter((n) => n.type === "character");
    expect(charNodes.length).toBe(2);
    expect(charNodes.map((n) => n.data.imageIds)).toEqual([["img_p2"], ["img_p1"]]);
  });

  it("supports two-stage Gemini copy (first_only / followup_only) and skips chained first frames", () => {
    const chars = new Map([
      [
        "chr_1",
        {
          id: "chr_1",
          name: "小林",
          images: [
            {
              id: "img_p1",
              characterId: "chr_1",
              kind: "portrait" as const,
              label: "默认定妆",
              assetId: "ast_p1",
              assetUrl: "/api/assets/ast_p1/file",
              isDefault: true,
              createdAt: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
    ]);
    const assets = new Map([
      [
        "pas_scene",
        {
          id: "pas_scene",
          kind: "scene" as const,
          name: "办公室",
          description: "开放式工位",
          imagePrompt: "",
          images: [
            {
              id: "pai_1",
              projectAssetId: "pas_scene",
              label: "默认",
              assetId: "ast_scene",
              assetUrl: "/api/assets/ast_scene/file",
              isDefault: true,
              createdAt: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
      [
        "pas_prop",
        {
          id: "pas_prop",
          kind: "prop" as const,
          name: "咖啡杯",
          description: "白色陶瓷杯",
          imagePrompt: "",
          images: [
            {
              id: "pai_2",
              projectAssetId: "pas_prop",
              label: "默认",
              assetId: "ast_prop",
              assetUrl: "/api/assets/ast_prop/file",
              isDefault: true,
              createdAt: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
    ]);

    const storyboard: EpisodeStoryboard = {
      story: "办公室连续接力长镜头测试",
      durationSec: 16,
      shotCount: 2,
      modeStrategy: "i2v",
      characterIds: ["chr_1"],
      characterImageMap: {},
      projectAssetIds: ["pas_scene", "pas_prop"],
      styleHint: "",
      updatedAt: "2026-01-01T00:00:00Z",
      shots: [
        {
          id: "sb_1",
          order: 1,
          title: "起势",
          durationSec: 8,
          mode: "i2v",
          characterIds: ["chr_1"],
          projectAssetIds: ["pas_scene", "pas_prop"],
          imagePrompt: "镜1首帧画面",
          keyframes: [
            { role: "first", prompt: "镜1首帧画面" },
            { role: "last", prompt: "镜1尾帧画面" },
          ],
          videoPrompt: "镜1动作。",
          subtitle: "",
          continueFromPrev: false,
        },
        {
          id: "sb_2",
          order: 2,
          title: "接力续拍",
          durationSec: 8,
          mode: "i2v",
          characterIds: ["chr_1"],
          projectAssetIds: ["pas_scene", "pas_prop"],
          imagePrompt: "镜2首帧（应被跳过）",
          keyframes: [
            { role: "first", prompt: "镜2首帧（应被跳过）" },
            { role: "last", prompt: "镜2尾帧画面" },
          ],
          videoPrompt: "镜2续拍动作。",
          subtitle: "",
          continueFromPrev: true,
        },
      ],
    };

    const stage1 = buildGeminiStoryboardCopyAll(
      storyboard,
      chars,
      "",
      undefined,
      assets,
      undefined,
      { stage: "first_only" }
    );
    expect(stage1).toContain("阶段 1：全部独立首帧");
    expect(stage1).toContain("镜1首帧画面");
    expect(stage1).not.toContain("镜2首帧（应被跳过）");
    expect(stage1).not.toContain("镜1尾帧画面");

    const stage2 = buildGeminiStoryboardCopyAll(
      storyboard,
      chars,
      "",
      undefined,
      assets,
      undefined,
      { stage: "followup_only" }
    );
    expect(stage2).toContain("阶段 2：中/尾帧锁首帧局部演进");
    expect(stage2).toContain("镜1尾帧画面");
    expect(stage2).toContain("镜2尾帧画面");
    expect(stage2).toContain("基于镜 1 首帧局部微调");
    expect(stage2).toContain("基于镜 1 尾帧局部微调");
    expect(stage2).toContain("咖啡杯");
    expect(stage2).not.toContain("【场景】办公室");
  });
});
