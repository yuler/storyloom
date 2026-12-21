import { describe, expect, it } from "bun:test";
import {
  DEFAULT_VIDEO_PARAMS,
  JobSchema,
  NO_SUBTITLES_PROMPT,
  joinPromptParts,
  resolveShot,
} from "./index";

describe("joinPromptParts", () => {
  it("joins English prefix, body, and suffix with spaces", () => {
    expect(
      joinPromptParts("Cinematic lighting", "A woman walks in rain", "No BGM.")
    ).toBe("Cinematic lighting A woman walks in rain No BGM.");
  });

  it("joins Chinese punctuation cleanly without extra spaces", () => {
    expect(
      joinPromptParts("2D 国漫搞笑 Q 版动画，", "远景仰拍开场。", "无背景音乐。")
    ).toBe("2D 国漫搞笑 Q 版动画，远景仰拍开场。无背景音乐。");
  });

  it("skips empty prefix or suffix", () => {
    expect(joinPromptParts("", "  solo prompt  ", "   ")).toBe("solo prompt");
  });
});

describe("resolveShot", () => {
  it("inherits defaults from system -> project -> episode -> shot", () => {
    const project = {
      stylePrefix: "2D 国漫，",
      styleSuffix: "无背景音乐。",
      defaults: { width: 1280, height: 720, steps: 4, gpu: "A100,L4" },
    };
    const episode = {
      defaults: { height: 544, length: 90 },
    };
    const shot = {
      id: "shot_01",
      name: "Shot 01",
      prompt: "主角推开门。",
      mode: "ref2va" as const,
      seed: 5101,
      length: 73,
    };

    const resolved = resolveShot(project, episode, shot);
    expect(resolved).toEqual({
      id: "shot_01",
      name: "Shot 01",
      mode: "ref2va",
      seed: 5101,
      prompt: `2D 国漫，主角推开门。无背景音乐。${NO_SUBTITLES_PROMPT}`,
      width: 1280,
      height: 544,
      length: 73,
      steps: 4,
      fps: DEFAULT_VIDEO_PARAMS.fps,
      gpu: "A100,L4",
    });
  });

  it("does not duplicate the no-subtitles guard when already present", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_03",
        name: "Shot 03",
        prompt: `角色微笑说话。${NO_SUBTITLES_PROMPT}`,
        mode: "i2v",
        seed: 7,
        length: 73,
      }
    );
    expect(resolved.prompt).toBe(`角色微笑说话。${NO_SUBTITLES_PROMPT}`);
  });

  it("falls back to episode and system defaults when shot length is null", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: { length: 100 } },
      {
        id: "shot_02",
        name: "Shot 02",
        prompt: "Rainy alley",
        mode: "t2v",
        seed: 42,
        length: null,
      }
    );
    expect(resolved.length).toBe(100);
    expect(resolved.width).toBe(DEFAULT_VIDEO_PARAMS.width);
    expect(resolved.gpu).toBe(DEFAULT_VIDEO_PARAMS.gpu);
  });
});

describe("JobSchema", () => {
  it("validates explore-colab compatible job.json payloads", () => {
    const parsed = JobSchema.parse({
      gpu: "A100,L4,G4",
      session: "h3-koufuju",
      defaults: {
        width: 960,
        height: 544,
        length: 124,
        steps: 4,
        fps: 24.0,
        ref_image_size: "match",
      },
      shots: [
        {
          id: "shot01",
          mode: "ref2va",
          ref_images: ["refs/char_yuanye.png"],
          seed: 5101,
          prompt: "hello",
        },
        {
          id: "shot02",
          mode: "i2v",
          ref_image: "refs/shot02.png",
          seed: 5102,
          prompt: "world",
          length: 73,
        },
      ],
    });
    expect(parsed.shots).toHaveLength(2);
    expect(parsed.shots[0].mode).toBe("ref2va");
  });
});
