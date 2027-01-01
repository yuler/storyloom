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
