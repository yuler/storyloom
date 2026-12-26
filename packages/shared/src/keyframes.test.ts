import { describe, expect, it } from "bun:test";
import {
  buildGeminiShotCopy,
  buildGeminiStoryboardCopyAll,
  clearShotImageOnCanvas,
  deriveShotPlansFromEpisode,
  ensureShotKeyframePlaceholders,
  flattenStoryboardKeyframeSlots,
  normalizeShotKeyframePrompts,
  removeShotImageFromCanvas,
  upsertShotImageOnCanvas,
  type CanvasEdge,
  type CanvasNode,
  type EpisodeStoryboard,
  type Shot,
  type StoryboardShotPlan,
} from "./index";

describe("multi-keyframe helpers", () => {
  it("normalizes keyframe order (first -> middle -> last), clamps middle position, and clears ref2va", () => {
    const normalized = normalizeShotKeyframePrompts({
      imagePrompt: "fallback first",
      keyframePrompts: [
        { role: "last", prompt: "  尾帧落点  " },
        { role: "middle", position: 150, prompt: "中间转折" },
        { role: "first", prompt: "首帧起势" },
      ],
      mode: "i2v",
    });
    expect(normalized).toEqual([
      { role: "first", prompt: "首帧起势" },
      { role: "middle", position: 99, prompt: "中间转折" },
      { role: "last", prompt: "尾帧落点" },
    ]);

    expect(
      normalizeShotKeyframePrompts({
        imagePrompt: "ignored",
        keyframePrompts: [{ role: "first", prompt: "ignored" }],
        mode: "ref2va",
      })
    ).toEqual([]);
  });

  it("flattens i2v shots into chronological keyframe slots matching Gemini order", () => {
    const shots: StoryboardShotPlan[] = [
      {
        id: "s1",
        order: 1,
        title: "推门",
        durationSec: 4,
        mode: "i2v",
        characterIds: [],
        imagePrompt: "门外全景",
        videoPrompt: "推门进入",
        subtitle: "",
      },
      {
        id: "s2",
        order: 2,
        title: "转身对话",
        durationSec: 8,
        mode: "i2v",
        characterIds: [],
        imagePrompt: "背影起势",
        keyframes: [
          { role: "first", prompt: "背影起势" },
          { role: "middle", position: 45, prompt: "半转身惊讶" },
          { role: "last", prompt: "正面特写微笑" },
        ],
        videoPrompt: "缓缓转身微笑",
        subtitle: "",
      },
      {
        id: "s3",
        order: 3,
        title: "纯表情反应",
        durationSec: 3,
        mode: "ref2va",
        characterIds: ["c1"],
        imagePrompt: "",
        videoPrompt: "眨眼微笑",
        subtitle: "",
      },
    ];

    const slots = flattenStoryboardKeyframeSlots(shots);
    expect(slots.map((s) => ({ key: s.key, roleLabel: s.roleLabel }))).toEqual([
      { key: "s1::first", roleLabel: "首帧" },
      { key: "s2::first", roleLabel: "首帧" },
      { key: "s2::middle", roleLabel: "中间帧 45%" },
      { key: "s2::last", roleLabel: "尾帧" },
    ]);

    const sb: EpisodeStoryboard = {
      story: "测试剧情",
      modeStrategy: "auto",
      characterIds: [],
      characterImageMap: {},
      styleHint: "",
      shots,
      updatedAt: "2026-12-24T00:00:00.000Z",
    };

    const allPrompt = buildGeminiStoryboardCopyAll(sb, new Map());
    expect(allPrompt).toContain("4 张独立的 16:9");
    expect(allPrompt).toContain("共 2 镜");
    expect(allPrompt).toContain("【镜 2 首帧：转身对话】");
    expect(allPrompt).toContain("【镜 2 中间帧 45%：转身对话】");
    expect(allPrompt).toContain("【镜 2 尾帧：转身对话】");

    const singleShotAll = buildGeminiShotCopy(shots[1], new Map());
    expect(singleShotAll).toContain("3 张独立的 16:9");
    expect(singleShotAll).toContain("【镜 2 中间帧 45%：转身对话】");

    const singleFrameOnly = buildGeminiShotCopy(
      shots[1],
      new Map(),
      undefined,
      undefined,
      undefined,
      { frameRole: "last" }
    );
    expect(singleFrameOnly).toContain("生成 1 张独立的 16:9");
    expect(singleFrameOnly).toContain("尾帧");
    expect(singleFrameOnly).toContain("正面特写微笑");
    expect(singleFrameOnly).not.toContain("背影起势");
  });

  it("upserts, derives, and removes per-role keyframe images on canvas", () => {
    const shot: Shot = {
      id: "sht_1",
      episodeId: "ep_1",
      sortOrder: 0,
      name: "镜 1：转身",
      imagePrompt: "首帧画面",
      keyframePrompts: [
        { role: "first", prompt: "首帧画面" },
        { role: "last", prompt: "尾帧画面" },
      ],
      prompt: "慢慢转身",
      subtitle: "",
      mode: "i2v",
      modeManual: false,
      seed: 42,
      seedLocked: false,
      length: 144,
      reviewStatus: "unreviewed",
      reviewNote: "",
      createdAt: "2026-12-24T00:00:00.000Z",
      updatedAt: "2026-12-24T00:00:00.000Z",
    };

    let nodes: CanvasNode[] = [
      { id: "n_shot", type: "shot", position: { x: 700, y: 80 }, data: { shotId: "sht_1" } },
    ];
    let edges: CanvasEdge[] = [];

    const up1 = upsertShotImageOnCanvas({
      shotId: "sht_1",
      label: "镜 1 首帧：转身",
      assetId: "ast_first",
      assetUrl: "/api/assets/ast_first/file",
      frameRole: "first",
      nodes,
      edges,
    });
    nodes = up1.nodes;
    edges = up1.edges;

    const up2 = upsertShotImageOnCanvas({
      shotId: "sht_1",
      label: "镜 1 尾帧：转身",
      assetId: "ast_last",
      assetUrl: "/api/assets/ast_last/file",
      frameRole: "last",
      nodes,
      edges,
    });
    nodes = up2.nodes;
    edges = up2.edges;

    const plans = deriveShotPlansFromEpisode({ shots: [shot], nodes, edges, fps: 24 });
    expect(plans[0].keyframes).toHaveLength(2);
    expect(plans[0].keyframes?.[0].assetId).toBe("ast_first");
    expect(plans[0].keyframes?.[1].role).toBe("last");
    expect(plans[0].keyframes?.[1].assetId).toBe("ast_last");

    const removedLast = removeShotImageFromCanvas({
      shotId: "sht_1",
      frameRole: "last",
      nodes,
      edges,
    });
    const plansAfter = deriveShotPlansFromEpisode({
      shots: [shot],
      nodes: removedLast.nodes,
      edges: removedLast.edges,
      fps: 24,
    });
    expect(plansAfter[0].keyframes?.[0].assetId).toBe("ast_first");
    expect(plansAfter[0].keyframes?.[1].assetId).toBeNull();
  });

  it("ensures missing keyframe placeholders and clears uploaded image while keeping placeholder", () => {
    const i2vShot: Shot = {
      id: "sht_1",
      episodeId: "ep_1",
      sortOrder: 0,
      name: "镜 1：转身",
      imagePrompt: "首帧画面",
      keyframePrompts: [
        { role: "first", prompt: "首帧画面" },
        { role: "last", prompt: "尾帧画面" },
      ],
      prompt: "慢慢转身",
      subtitle: "",
      mode: "i2v",
      modeManual: false,
      seed: 42,
      seedLocked: false,
      length: 144,
      reviewStatus: "unreviewed",
      reviewNote: "",
      createdAt: "2026-12-24T00:00:00.000Z",
      updatedAt: "2026-12-24T00:00:00.000Z",
    };
    const refShot: Shot = {
      ...i2vShot,
      id: "sht_2",
      sortOrder: 1,
      name: "镜 2：纯对白",
      mode: "ref2va",
      imagePrompt: "",
      keyframePrompts: [],
    };

    const nodes: CanvasNode[] = [
      { id: "n_s1", type: "shot", position: { x: 700, y: 80 }, data: { shotId: "sht_1" } },
      { id: "n_s2", type: "shot", position: { x: 700, y: 350 }, data: { shotId: "sht_2" } },
    ];
    const ensured = ensureShotKeyframePlaceholders({
      shots: [i2vShot, refShot],
      nodes,
      edges: [],
    });
    expect(ensured.updated).toBe(true);
    const imgNodes = ensured.nodes.filter((n) => n.type === "image");
    expect(imgNodes).toHaveLength(2);
    expect(imgNodes.map((n) => n.data.label)).toEqual([
      "镜 1 首帧：转身",
      "镜 1 尾帧：转身",
    ]);
    expect(imgNodes.every((n) => !n.data.assetId && !n.data.assetUrl)).toBe(true);

    // Calling again is idempotent
    const ensuredAgain = ensureShotKeyframePlaceholders({
      shots: [i2vShot, refShot],
      nodes: ensured.nodes,
      edges: ensured.edges,
    });
    expect(ensuredAgain.updated).toBe(false);

    // Upload then clear keeps the placeholder node and edge
    const uploaded = upsertShotImageOnCanvas({
      shotId: "sht_1",
      label: "镜 1 首帧：转身",
      assetId: "ast_1",
      assetUrl: "/api/assets/ast_1/file",
      frameRole: "first",
      nodes: ensured.nodes,
      edges: ensured.edges,
    });
    expect(uploaded.nodes.filter((n) => n.type === "image")).toHaveLength(2);

    const cleared = clearShotImageOnCanvas({
      shotId: "sht_1",
      frameRole: "first",
      nodes: uploaded.nodes,
      edges: uploaded.edges,
    });
    expect(cleared.updated).toBe(true);
    expect(cleared.nodes.filter((n) => n.type === "image")).toHaveLength(2);
    expect(cleared.edges).toHaveLength(2);
    expect(cleared.nodes.some((n) => n.type === "image" && n.data.assetId)).toBe(false);
  });
});
