import { describe, expect, test } from "bun:test";
import {
  buildGeminiProjectAssetsBatchPrompt,
  buildGeminiStoryboardCopyAll,
  resolveEpisodeGeminiRefs,
  type Character,
  type EpisodeStoryboard,
  type ProjectAsset,
} from "./index";

describe("project assets & storyboard reference numbering", () => {
  const charA: Character = {
    id: "chr_1",
    name: "小明",
    summary: "",
    description: "短发青年",
    outfits: [],
    images: [
      {
        id: "cimg_1",
        characterId: "chr_1",
        kind: "portrait",
        label: "日常",
        assetId: "ast_c1",
        assetUrl: "/api/assets/ast_c1/file",
        isDefault: true,
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };

  const sceneLivingRoom: ProjectAsset = {
    id: "pas_1",
    projectId: "prj_1",
    kind: "scene",
    name: "客厅",
    description: "暖色调木质客厅，落地窗透进下午阳光",
    imagePrompt: "暖色调木质客厅空镜",
    sortOrder: 0,
    images: [
      {
        id: "pimg_1",
        projectAssetId: "pas_1",
        label: "主视角",
        assetId: "ast_p1",
        assetUrl: "/api/assets/ast_p1/file",
        isDefault: true,
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };

  const propPhone: ProjectAsset = {
    id: "pas_2",
    projectId: "prj_1",
    kind: "prop",
    name: "复古手机",
    description: "银色金属翻盖手机",
    imagePrompt: "银色金属翻盖手机设定图",
    sortOrder: 1,
    images: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };

  test("numbers project assets sequentially after character portraits", () => {
    const storyboard: EpisodeStoryboard = {
      story: "小明在客厅拿起复古手机",
      modeStrategy: "i2v",
      characterIds: ["chr_1"],
      characterImageMap: {},
      projectAssetIds: ["pas_1", "pas_2"],
      styleHint: "",
      shots: [
        {
          id: "sb_1",
          order: 1,
          title: "接电话",
          durationSec: 4,
          mode: "i2v",
          characterIds: ["chr_1"],
          projectAssetIds: ["pas_1", "pas_2"],
          imagePrompt: "小明站在客厅里低头看复古手机",
          videoPrompt: "镜头推进",
          subtitle: "",
        },
      ],
      updatedAt: "2026-01-01T00:00:00Z",
    };

    const charsById = new Map([[charA.id, charA]]);
    const assetsById = new Map([
      [sceneLivingRoom.id, sceneLivingRoom],
      [propPhone.id, propPhone],
    ]);

    const resolved = resolveEpisodeGeminiRefs(
      storyboard,
      charsById,
      undefined,
      assetsById
    );
    expect(resolved.allSlots).toHaveLength(1);
    expect(resolved.allProjectAssetSlots).toHaveLength(1);
    expect(resolved.allProjectAssetSlots[0]!.imageIndex).toBe(2);
    expect(resolved.allImageSlots).toHaveLength(2);

    const prompt = buildGeminiStoryboardCopyAll(
      storyboard,
      charsById,
      "2D 动画风格",
      undefined,
      assetsById
    );
    expect(prompt).toContain("图 1：小明");
    expect(prompt).toContain("图 2：【场景】客厅");
    expect(prompt).toContain("【道具】复古手机（暂无参考图");
    expect(prompt).toContain("素材：客厅（图 2）、复古手机");
  });

  test("builds batch Gemini prompt for project assets in order", () => {
    const elementScreen: ProjectAsset = {
      id: "pas_3",
      projectId: "prj_1",
      kind: "element",
      name: "转账警报屏",
      description: "显示红色警报框的暗色显示器",
      imagePrompt: "Dark computer monitor with red alert popup, no people, no hands",
      sortOrder: 2,
      images: [],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    const batch = buildGeminiProjectAssetsBatchPrompt(
      [sceneLivingRoom, propPhone, elementScreen],
      "写实摄影，自然皮肤纹理与发丝细节",
      "现代都市商战背景"
    );
    expect(batch).toContain("逐张生成 3 张独立");
    expect(batch).toContain("【素材 1｜场景：客厅】");
    expect(batch).toContain("【素材 2｜道具：复古手机】");
    expect(batch).toContain("【素材 3｜元素：转账警报屏】");
    expect(batch).toContain("严禁出现任何人物、人影、手部或任何人体局部");
    expect(batch).toContain("忽略其中涉及的任何角色人物、剧情动作以及皮肤/发丝等人体描述");
    expect(batch).toContain("项目世界观参考");
    expect(batch).toContain("严格无人物、无人手、无任何人体部位");
  });
});
