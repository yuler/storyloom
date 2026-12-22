import { describe, expect, it } from "bun:test";
import {
  buildGeminiShotCopy,
  buildGeminiStoryboardCopyAll,
  durationSecToFrames,
  pickStoryboardCharacterImage,
  resolveStoryboardCharacterRefs,
  sortNamedItemsNaturally,
} from "./storyboard";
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
});
