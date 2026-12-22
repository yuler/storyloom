import { describe, expect, it } from "bun:test";
import { resolveCharacterStyling } from "./character";
import {
  buildGeminiShotCopy,
  buildGeminiStoryboardCopyAll,
  durationSecToFrames,
  pickStoryboardCharacterImage,
  resolveEpisodeGeminiRefs,
  resolveStoryboardCharacterRefs,
  sortNamedItemsNaturally,
} from "./storyboard";
import { buildStoryboardCanvasSync } from "./storyboardCanvas";
import type { CharacterImage, EpisodeStoryboard } from "./schemas";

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

  it("picks storyboard character image with explicit -> default portrait/outfit -> portrait -> outfit -> first priority", () => {
    const realImg = makeImg("img_real", "chr_1", "real", false);
    const portraitImg = makeImg("img_port", "chr_1", "portrait", false);
    const outfitImg = makeImg("img_out", "chr_1", "outfit", true);

    expect(
      pickStoryboardCharacterImage(
        { images: [realImg, portraitImg, outfitImg] },
        "img_real"
      )?.id
    ).toBe("img_real");
    expect(
      pickStoryboardCharacterImage({ images: [realImg, portraitImg, outfitImg] })
        ?.id
    ).toBe("img_out");
    expect(
      pickStoryboardCharacterImage({ images: [realImg, portraitImg] })?.id
    ).toBe("img_port");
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
          outfits: [
            {
              id: "coft_1",
              characterId: "chr_1",
              name: "默认服装",
              description: "深灰风衣",
              isDefault: true,
              sortOrder: 0,
              createdAt: "2026-12-21T00:00:00.000Z",
              updatedAt: "2026-12-21T00:00:00.000Z",
            },
          ],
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
          outfits: [
            {
              id: "coft_2",
              characterId: "chr_2",
              name: "默认服装",
              description: "棕色围裙",
              isDefault: true,
              sortOrder: 0,
              createdAt: "2026-12-21T00:00:00.000Z",
              updatedAt: "2026-12-21T00:00:00.000Z",
            },
          ],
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
          outfits: [
            {
              id: "coft_3",
              characterId: "chr_3",
              name: "默认服装",
              description: "米白毛衣",
              isDefault: true,
              sortOrder: 0,
              createdAt: "2026-12-21T00:00:00.000Z",
              updatedAt: "2026-12-21T00:00:00.000Z",
            },
          ],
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
          videoPrompt: "咖啡馆暖光特写，苏晚笑着说：“好久不见。”",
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
    expect(all).not.toContain("【镜 3：苏晚特写】");
    expect(all).toContain("故事背景 / 剧情概要：\n雨夜重逢");
    expect(all).toContain("日系动画");
    expect(all).toContain(
      "- 图 1：林深（设定：冷静瘦削的年轻男侦探；穿搭：深灰风衣）"
    );
    expect(all).toContain("- 路人甲（暂无参考图，请按文字设定绘制；设定：书店老板；穿搭：棕色围裙）");
    expect(all).toContain(
      "- 图 2：苏晚（设定：温柔短发女生；穿搭：米白毛衣）"
    );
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
    expect(single).toContain("故事背景：\n雨夜重逢");
    expect(single).toContain("- 图 1：林深");
    expect(single).toContain("- 图 2：苏晚");
    expect(single).not.toContain("路人甲");
  });

  it("resolves portrait + outfit inheritance, dual-slot Gemini refs, and shot-level outfit overrides", () => {
    const avatar = { ...makeImg("img_av", "chr_1", "avatar"), label: "Q版头像" };
    const p1 = { ...makeImg("img_p1", "chr_1", "portrait", true), label: "Live2D设定稿" };
    const p2 = { ...makeImg("img_p2", "chr_1", "portrait", false), label: "水彩插画风" };
    const o1 = { ...makeImg("img_o1", "chr_1", "outfit", true), label: "日常休闲" };
    const o2 = { ...makeImg("img_o2", "chr_1", "outfit", false), label: "居家睡衣" };
    const o3 = { ...makeImg("img_o3", "chr_1", "outfit", false), label: "正装西装" };

    const char = {
      id: "chr_1",
      name: "原野",
      summary: "爱吐槽的程序员",
      description: "黑框眼镜，微卷短发",
      outfits: [],
      images: [avatar, p1, p2, o1, o2, o3],
    };

    // Inheritance: Project overrides portrait to p2 & outfit to o2; Shot overrides outfit to o3.
    const resolved = resolveCharacterStyling(char, {
      projectCast: { portraitImageId: "img_p2", outfitImageId: "img_o2" },
      shotOutfitImageId: "img_o3",
    });
    expect(resolved.portraitImage?.id).toBe("img_p2");
    expect(resolved.outfitImage?.id).toBe("img_o3");
    expect(resolved.ref2vaImage?.id).toBe("img_o3");
    expect(resolved.outfitText).toBe("正装西装");

    const chars = new Map([["chr_1", char]]);
    const storyboard: EpisodeStoryboard = {
      story: "早上在家穿睡衣，出门换休闲装。",
      durationSec: 10,
      shotCount: 2,
      modeStrategy: "i2v",
      characterIds: ["chr_1"],
      characterImageMap: {},
      characterStylingMap: {
        chr_1: { portraitImageId: "img_p2", outfitImageId: "img_o2" },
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
          characterOutfitOverrides: { chr_1: "img_o1" },
          imagePrompt: "原野换好日常休闲装走出家门",
          videoPrompt: "原野推门而出",
          subtitle: "",
        },
      ],
    };

    const gemini = resolveEpisodeGeminiRefs(storyboard, chars);
    expect(gemini.allSlots.map((s) => [s.imageIndex, s.role, s.image.id, Boolean(s.isShotOverride)])).toEqual([
      [1, "portrait", "img_p2", false],
      [2, "outfit", "img_o2", false],
      [3, "outfit", "img_o1", true],
    ]);

    const allPrompt = buildGeminiStoryboardCopyAll(storyboard, chars);
    expect(allPrompt).toContain("图 1（定妆照，锚定脸部/发型/表情与画风）+ 图 2（服装：居家睡衣，严格按此图穿搭）");
    expect(allPrompt).toContain("图 3：原野 单镜换装（服装：日常休闲");
    expect(allPrompt).toContain("出场：原野（定妆 图 1 + 服装 图 2）");
    expect(allPrompt).toContain("出场：原野（定妆 图 1 + 换装 图 3：服装：日常休闲）");

    // Canvas sync splits into 2 CharacterNodes (one per outfit) using ref2vaImage (outfit first).
    const syncRes = buildStoryboardCanvasSync({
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
    expect(charNodes.map((n) => n.data.imageIds)).toEqual([["img_o2"], ["img_o1"]]);
  });
});
