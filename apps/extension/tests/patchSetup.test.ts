import { describe, expect, test } from "bun:test";
import {
  buildGeminiPatchPrompt,
  extractEpisodeKeyframeSlots,
} from "../src/lib/patchData.ts";
import {
  buildEpisodeSetupPrompt,
  buildEpisodeSetupStepPrompt,
  buildEpisodeSetupSteps,
  buildShotContinuityInstruction,
  buildShotContinuityMap,
  resolveEpisodeSetupCandidates,
} from "../src/lib/patchSetup.ts";
import type {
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
    summary: "27岁年轻打工人",
    images: [
      {
        id: "img_lin_p1",
        kind: "portrait",
        label: "正面定妆",
        isDefault: true,
        assetUrl: "/api/assets/lin_p1/file",
      },
    ],
  },
  {
    id: "chr_boss",
    name: "王总",
    summary: "微胖老板",
    images: [
      {
        id: "img_boss_p1",
        kind: "portrait",
        label: "西装定妆",
        isDefault: true,
        assetUrl: "/api/assets/boss_p1/file",
      },
    ],
  },
];

const PROJECT: StoryloomProject = {
  id: "prj_1",
  name: "我的同事是AI",
  stylePrefix: "3D动画电影质感",
  styleSuffix: "柔和自然光",
  defaults: { width: 720, height: 1280 },
  cast: [
    { characterId: "chr_lin", portraitImageId: "img_lin_p1" },
    { characterId: "chr_boss", portraitImageId: "img_boss_p1" },
  ],
};

const PROJECT_ASSETS: StoryloomProjectAsset[] = [
  {
    id: "pas_desk",
    projectId: "prj_1",
    kind: "scene",
    name: "办公室工位",
    description: "靠窗木桌与黑色人体工学椅",
    images: [{ id: "pai_1", isDefault: true, assetUrl: "/api/assets/desk/file" }],
  },
  {
    id: "pas_boss_room",
    projectId: "prj_1",
    kind: "scene",
    name: "老板办公室",
    description: "落地窗与大班台",
    images: [{ id: "pai_2", isDefault: true, assetUrl: "/api/assets/boss_room/file" }],
  },
];

const EPISODE: StoryloomEpisodeDetail = {
  id: "ep_4",
  name: "EP04 AI客服",
  storyboard: {
    story: "小林和王总讨论AI客服退货。",
    styleHint: "9:16竖屏轻喜剧",
    characterIds: ["chr_lin", "chr_boss"],
    projectAssetIds: ["pas_desk", "pas_boss_room"],
    shots: [
      {
        id: "sb_1",
        order: 1,
        title: "钩子：股份换退货",
        mode: "i2v",
        characterIds: ["chr_lin"],
        projectAssetIds: ["pas_desk"],
        keyframes: [
          { role: "first", prompt: "办公室工位近景，小林坐在工位前看屏幕。" },
          { role: "last", prompt: "小林震惊抬头。" },
        ],
      },
      {
        id: "sb_2",
        order: 2,
        title: "继续在工位",
        mode: "i2v",
        characterIds: ["chr_lin"],
        projectAssetIds: ["pas_desk"],
        keyframes: [
          { role: "first", prompt: "同工位另一角度，小林拿起手机。" },
        ],
      },
      {
        id: "sb_3",
        order: 3,
        title: "老板画饼",
        mode: "i2v",
        characterIds: ["chr_boss"],
        projectAssetIds: ["pas_boss_room"],
        keyframes: [
          { role: "first", prompt: "老板办公室中景，王总微笑比划。" },
        ],
      },
      {
        id: "sb_4",
        order: 4,
        title: "未绑定场景的镜头",
        mode: "i2v",
        characterIds: ["chr_lin"],
        projectAssetIds: [],
        keyframes: [
          { role: "first", prompt: "小林皱眉劝阻。" },
        ],
      },
    ],
  },
};

describe("episode setup & shot continuity", () => {
  test("collects all episode characters and project assets with captions and no-draw setup prompt", () => {
    const slots = extractEpisodeKeyframeSlots({
      episode: EPISODE,
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });

    const setupRefs = resolveEpisodeSetupCandidates({
      episode: EPISODE,
      slots,
      characters: CHARACTERS,
      projectAssets: PROJECT_ASSETS,
      project: PROJECT,
      apiUrl: API_URL,
    });

    expect(setupRefs.map((r) => r.label)).toEqual([
      "角色·小林",
      "角色·王总",
      "场景·办公室工位",
      "场景·老板办公室",
    ]);
    expect(setupRefs.every((r) => r.defaultSelected)).toBe(true);

    const setupPrompt = buildEpisodeSetupPrompt({
      project: PROJECT,
      episode: EPISODE,
      selectedRefs: setupRefs,
      totalShots: 4,
    });

    expect(setupPrompt).toContain("《EP04 AI客服》");
    expect(setupPrompt).toContain("共 4 镜");
    expect(setupPrompt).toContain("角色图1：角色·小林（正面定妆） — 27岁年轻打工人");
    expect(setupPrompt).toContain("素材图1：场景·办公室工位（场景） — 靠窗木桌与黑色人体工学椅");
    expect(setupPrompt).toContain("3D动画电影质感");
    expect(setupPrompt).toContain("小林和王总讨论AI客服退货。");
    expect(setupPrompt).toContain("桌子、椅子、窗户");
    expect(setupPrompt).toContain("先不要生成任何图片");
  });

  test("splits characters and assets into steps and chunks >10 categories cleanly", () => {
    const slots = extractEpisodeKeyframeSlots({
      episode: EPISODE,
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });
    const baseRefs = resolveEpisodeSetupCandidates({
      episode: EPISODE,
      slots,
      characters: CHARACTERS,
      projectAssets: PROJECT_ASSETS,
      project: PROJECT,
      apiUrl: API_URL,
    });

    // Even when total <= 10, characters and assets split into 2 steps
    const twoSteps = buildEpisodeSetupSteps(baseRefs);
    expect(twoSteps).toHaveLength(2);
    expect(twoSteps[0]!.kind).toBe("character");
    expect(twoSteps[0]!.refs).toHaveLength(2);
    expect(twoSteps[1]!.kind).toBe("project_asset");
    expect(twoSteps[1]!.refs).toHaveLength(2);

    // 2 characters + 12 assets => 3 steps: 2 chars, 10 assets, 2 assets
    const extraAssets = Array.from({ length: 10 }, (_, idx) => ({
      ...baseRefs[2]!,
      id: `setup:pas:extra_${idx + 1}`,
      entityId: `pas_extra_${idx + 1}`,
      entityName: `道具${idx + 1}`,
      label: `道具·道具${idx + 1}`,
      sublabel: "道具",
    }));
    const threeSteps = buildEpisodeSetupSteps([...baseRefs, ...extraAssets]);
    expect(threeSteps).toHaveLength(3);
    expect(threeSteps.map((s) => `${s.shortLabel}:${s.refs.length}:${s.figureStartIndex}`)).toEqual([
      "角色:2:1",
      "素材 1/2:10:1",
      "素材 2/2:2:11",
    ]);

    const p1 = buildEpisodeSetupStepPrompt({
      project: PROJECT,
      episode: EPISODE,
      step: threeSteps[0]!,
      totalShots: 4,
    });
    expect(p1).toContain("分 3 步发送给你");
    expect(p1).toContain("第 1/3 步：角色设定");
    expect(p1).toContain("【画风与故事背景】");
    expect(p1).toContain("角色图1：角色·小林");
    expect(p1).toContain("请继续发送下一批");
    expect(p1).not.toContain("【分镜生成规则（全片严格遵守）】");

    const p2 = buildEpisodeSetupStepPrompt({
      project: PROJECT,
      episode: EPISODE,
      step: threeSteps[1]!,
      totalShots: 4,
    });
    expect(p2).toContain("第 2/3 步：场景/道具素材（第 1/2 批）");
    expect(p2).toContain("素材图1：场景·办公室工位");
    expect(p2).toContain("请继续发送下一批");
    expect(p2).not.toContain("【画风与故事背景】");
    expect(p2).not.toContain("【分镜生成规则（全片严格遵守）】");

    const p3 = buildEpisodeSetupStepPrompt({
      project: PROJECT,
      episode: EPISODE,
      step: threeSteps[2]!,
      totalShots: 4,
    });
    expect(p3).toContain("第 3/3 步（最后一步）：场景/道具素材（第 2/2 批）");
    expect(p3).toContain("素材图11（本轮第 1 张）：道具·道具9");
    expect(p3).toContain("【分镜生成规则（全片严格遵守）】");
    expect(p3).toContain("请发送第 1 镜");

    // 0 refs => 1 rules_only step
    const emptySteps = buildEpisodeSetupSteps([]);
    expect(emptySteps).toHaveLength(1);
    expect(emptySteps[0]!.kind).toBe("rules_only");
    const emptyPrompt = buildEpisodeSetupStepPrompt({
      project: PROJECT,
      episode: EPISODE,
      step: emptySteps[0]!,
      totalShots: 4,
    });
    expect(emptyPrompt).toContain("【分镜生成规则（全片严格遵守）】");
    expect(emptyPrompt).toContain("请发送第 1 镜");
  });

  test("computes shot number and same-scene / scene-change / unknown continuity instructions", () => {
    const slots = extractEpisodeKeyframeSlots({
      episode: EPISODE,
      apiUrl: API_URL,
      characters: CHARACTERS,
      project: PROJECT,
    });
    const setupRefs = resolveEpisodeSetupCandidates({
      episode: EPISODE,
      slots,
      characters: CHARACTERS,
      projectAssets: PROJECT_ASSETS,
      project: PROJECT,
      apiUrl: API_URL,
    });
    const continuityMap = buildShotContinuityMap({
      slots,
      projectAssets: PROJECT_ASSETS,
      setupRefs,
    });

    // Shot 1 first frame
    const s1First = continuityMap.get("sb:sb_1")!;
    expect(s1First.shotNumber).toBe(1);
    expect(s1First.totalShots).toBe(4);
    const s1FirstText = buildShotContinuityInstruction(s1First);
    expect(s1FirstText).toContain("这是第 1 镜（共 4 镜） · 首帧");
    expect(s1FirstText).toContain("办公室工位（开场素材图1）");

    // Shot 1 last frame (text-only vs with first-frame image ref attached)
    const s1Last = continuityMap.get("sb:sb_1::last")!;
    expect(s1Last.shotNumber).toBe(1);
    expect(s1Last.frameRole).toBe("last");
    const s1LastText = buildShotContinuityInstruction(s1Last);
    expect(s1LastText).toContain("第 1 镜（共 4 镜）· 尾帧");
    expect(s1LastText).toContain("桌子、椅子、窗户");

    const s1LastWithRefText = buildShotContinuityInstruction(s1Last, {
      hasFirstFrameRef: true,
    });
    expect(s1LastWithRefText).toBe("【第 1 镜（共 4 镜）· 尾帧】");
    expect(s1LastWithRefText).not.toContain("刚才生成");

    const s1LastPromptWithRef = buildGeminiPatchPrompt({
      slots: [slots[1]!],
      selectedRefs: [
        {
          id: "first:sb:sb_1",
          kind: "first_frame",
          label: "同镜首帧",
          assetUrl: `${API_URL}/api/assets/f1/file`,
          defaultSelected: true,
        },
      ],
      continuity: s1Last,
    });
    expect(s1LastPromptWithRef).toContain("【第 1 镜（共 4 镜）· 尾帧】");
    expect(s1LastPromptWithRef).toContain("请严格以图1（同镜首帧）为构图、机位轴线、透视与背景布局底图做局部演进");
    expect(s1LastPromptWithRef).not.toContain("刚才生成");

    // Shot 2 (same scene as Shot 1)
    const s2 = continuityMap.get("sb:sb_2")!;
    expect(s2.shotNumber).toBe(2);
    expect(s2.sceneRelation).toBe("same_scene");
    const s2Prompt = buildGeminiPatchPrompt({
      slots: [slots[2]!],
      selectedRefs: [],
      continuity: s2,
    });
    expect(s2Prompt).not.toContain("【附件参考图说明】");
    expect(s2Prompt).toContain("这是第 2 镜（共 4 镜）");
    expect(s2Prompt).toContain("本镜与第 1 镜处于同一场景");
    expect(s2Prompt).toContain("桌子、椅子、窗户");

    // Shot 3 (scene change from pas_desk -> pas_boss_room)
    const s3 = continuityMap.get("sb:sb_3")!;
    expect(s3.shotNumber).toBe(3);
    expect(s3.sceneRelation).toBe("scene_change");
    const s3Text = buildShotContinuityInstruction(s3);
    expect(s3Text).toContain("切换至新场景「老板办公室（开场素材图2）」");

    // Shot 4 (unbound scene -> conservative continuity reminder)
    const s4 = continuityMap.get("sb:sb_4")!;
    expect(s4.shotNumber).toBe(4);
    expect(s4.sceneRelation).toBe("unknown");
    const s4Text = buildShotContinuityInstruction(s4);
    expect(s4Text).toContain("若本镜与上一镜处于同一空间");
    expect(s4Text).toContain("桌子、椅子、窗户");
  });
});
