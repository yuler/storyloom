import { describe, expect, it } from "bun:test";
import type { GenerationView, Shot } from "@storyloom/shared";
import {
  buildEpisodeHeaderStatsTooltip,
  computeEpisodeHeaderStats,
  formatCompactDuration,
  type CanvasGraphLike,
} from "./EpisodeHeaderStats";

function makeShot(overrides: Partial<Shot> & { id: string }): Shot {
  return {
    episodeId: "ep_1",
    sceneId: "scn_1",
    sortOrder: 0,
    name: "镜 1",
    prompt: "test",
    imagePrompt: "",
    keyframePrompts: [],
    subtitle: "",
    mode: "i2v",
    modeManual: false,
    seed: 1,
    seedLocked: false,
    continueFromPrev: false,
    length: 120,
    reviewStatus: "unreviewed",
    reviewNote: "",
    reviewUpdatedAt: null,
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeGen(
  overrides: Partial<GenerationView> & { id: string; shotId: string }
): GenerationView {
  return {
    episodeId: "ep_1",
    status: "done",
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  } as GenerationView;
}

describe("formatCompactDuration", () => {
  it("formats sub-minute, exact minute, and minute+second durations", () => {
    expect(formatCompactDuration(0)).toBe("0秒");
    expect(formatCompactDuration(45)).toBe("45秒");
    expect(formatCompactDuration(60)).toBe("1分");
    expect(formatCompactDuration(82)).toBe("1分22秒");
    expect(formatCompactDuration(600)).toBe("10分");
  });
});

describe("computeEpisodeHeaderStats", () => {
  it("counts shots, duration, wired keyframes, fallback keyframes, and non-discarded done videos", () => {
    const shots: Shot[] = [
      makeShot({ id: "s1", length: 120, mode: "i2v" }), // 5s
      makeShot({ id: "s2", length: 168, mode: "i2v" }), // 7s
      makeShot({ id: "s3", length: null, mode: "ref2va" }), // default 96 -> 4s
      makeShot({
        id: "s4",
        length: 144,
        mode: "i2v",
        keyframePrompts: [
          { role: "first", prompt: "a" },
          { role: "last", prompt: "b" },
        ],
      }), // 6s, unwired fallback -> 2 slots, 0 ready
    ];

    const canvases: CanvasGraphLike[] = [
      {
        nodes: [
          {
            id: "n_s1",
            type: "shot",
            position: { x: 0, y: 0 },
            data: { shotId: "s1" },
          },
          {
            id: "n_s2",
            type: "shot",
            position: { x: 0, y: 0 },
            data: { shotId: "s2" },
          },
          {
            id: "n_img1",
            type: "image",
            position: { x: 0, y: 0 },
            data: { assetUrl: "/api/assets/a1/file" },
          },
          {
            id: "n_img2",
            type: "image",
            position: { x: 0, y: 0 },
            data: { label: "empty" },
          },
          {
            id: "n_img3",
            type: "image",
            position: { x: 0, y: 0 },
            data: { assetId: "ast_3" },
          },
        ],
        edges: [
          { source: "n_img1", target: "n_s1" },
          { source: "n_img2", target: "n_s1" },
          { source: "n_img3", target: "n_s2" },
        ],
      },
    ];

    const generationsByShotId = new Map<string, GenerationView[]>([
      ["s1", [makeGen({ id: "g1", shotId: "s1", status: "done" })]],
      [
        "s2",
        [
          makeGen({
            id: "g2",
            shotId: "s2",
            status: "done",
            discardedAt: "2027-01-01T00:01:00Z",
          }),
        ],
      ],
      ["s3", [makeGen({ id: "g3", shotId: "s3", status: "failed" })]],
    ]);

    const result = computeEpisodeHeaderStats({
      shots,
      canvases,
      generationsByShotId,
      defaultFps: 24,
      defaultLength: 96,
    });

    expect(result).toEqual({
      shotCount: 4,
      durationSec: 22,
      keyframeReadyCount: 2,
      keyframeTotalCount: 5,
      videoDoneCount: 1,
    });
  });

  it("excludes waiting and auto-extracted handoff first frames while still counting manual overrides and last frames", () => {
    const shots: Shot[] = [
      makeShot({ id: "s1", sortOrder: 0, length: 192, mode: "i2v" }),
      makeShot({
        id: "s2",
        sortOrder: 1,
        length: 192,
        mode: "i2v",
        continueFromPrev: true,
      }),
      makeShot({
        id: "s3",
        sortOrder: 2,
        length: 192,
        mode: "i2v",
        continueFromPrev: true,
      }),
      makeShot({
        id: "s4",
        sortOrder: 3,
        length: 192,
        mode: "i2v",
        continueFromPrev: true,
      }),
    ];

    const canvases: CanvasGraphLike[] = [
      {
        nodes: [
          { id: "n_s1", type: "shot", position: { x: 0, y: 0 }, data: { shotId: "s1" } },
          { id: "n_s2", type: "shot", position: { x: 0, y: 0 }, data: { shotId: "s2" } },
          { id: "n_s3", type: "shot", position: { x: 0, y: 0 }, data: { shotId: "s3" } },
          { id: "n_s4", type: "shot", position: { x: 0, y: 0 }, data: { shotId: "s4" } },
          // s1 first frame (normal ready Gemini keyframe)
          { id: "img_s1_first", type: "image", position: { x: 0, y: 0 }, data: { assetId: "a1" } },
          // s2 first frame (waiting auto-handoff placeholder -> excluded)
          { id: "img_s2_first", type: "image", position: { x: 0, y: 0 }, data: { label: "镜 2 首帧" } },
          // s2 last frame (explicit Gemini last frame -> counted as not ready)
          { id: "img_s2_last", type: "image", position: { x: 0, y: 0 }, data: { label: "镜 2 尾帧" } },
          // s3 first frame (already auto-extracted from s2 video -> still excluded so denominator stays stable)
          {
            id: "img_s3_first",
            type: "image",
            position: { x: 0, y: 0 },
            data: { assetId: "a_ext", extractedFromShotId: "s2" },
          },
          // s4 first frame (user manually uploaded override -> counted as 1/1)
          { id: "img_s4_first", type: "image", position: { x: 0, y: 0 }, data: { assetId: "a_manual" } },
        ],
        edges: [
          { source: "img_s1_first", target: "n_s1", data: { frameRole: "first" } },
          { source: "img_s2_first", target: "n_s2", data: { frameRole: "first" } },
          { source: "img_s2_last", target: "n_s2", data: { frameRole: "last" } },
          { source: "img_s3_first", target: "n_s3", data: { frameRole: "first" } },
          { source: "img_s4_first", target: "n_s4", data: { frameRole: "first" } },
        ],
      },
    ];

    const result = computeEpisodeHeaderStats({
      shots,
      canvases,
      generationsByShotId: new Map(),
      defaultFps: 24,
      defaultLength: 192,
    });

    expect(result).toEqual({
      shotCount: 4,
      durationSec: 32,
      keyframeReadyCount: 2,
      keyframeTotalCount: 3,
      autoHandoffCount: 2,
      videoDoneCount: 0,
    });

    expect(buildEpisodeHeaderStatsTooltip({ current: result })).toBe(
      "4 镜 · 32秒 · 关键帧 2/3（另含 2 个自动接力首帧） · 视频 0/4"
    );
  });

  it("formats single-scene and multi-scene tooltips", () => {
    expect(
      buildEpisodeHeaderStatsTooltip({
        current: {
          shotCount: 11,
          durationSec: 82,
          keyframeReadyCount: 5,
          keyframeTotalCount: 14,
          videoDoneCount: 3,
        },
        total: {
          shotCount: 42,
          durationSec: 360,
          keyframeReadyCount: 18,
          keyframeTotalCount: 50,
          videoDoneCount: 10,
        },
        scopeLabel: "本场",
      })
    ).toBe(
      "本场：11 镜 · 1分22秒 · 关键帧 5/14 · 视频 3/11\n全集：42 镜 · 6分 · 关键帧 18/50 · 视频 10/42"
    );
  });
});
