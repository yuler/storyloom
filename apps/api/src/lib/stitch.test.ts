import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildSrt,
  computeTimelineCues,
  findActiveVersionByShotId,
  formatSrtTime,
  orderEpisodeShots,
  probeClip,
  runFfmpegStitch,
} from "./stitch";

describe("stitch helpers", () => {
  it("formats SRT timestamps accurately", () => {
    expect(formatSrtTime(0)).toBe("00:00:00,000");
    expect(formatSrtTime(3.75)).toBe("00:00:03,750");
    expect(formatSrtTime(65.125)).toBe("00:01:05,125");
    expect(formatSrtTime(-1)).toBe("00:00:00,000");
  });

  it("builds valid SRT skipping empty cues", () => {
    const srt = buildSrt([
      { startSec: 0.05, endSec: 3.4, text: "第一句字幕" },
      { startSec: 3.5, endSec: 7.0, text: "   " },
      { startSec: 7.1, endSec: 10.5, text: "第二句字幕" },
    ]);
    expect(srt).toContain("1\n00:00:00,050 --> 00:00:03,400\n第一句字幕\n");
    expect(srt).toContain("2\n00:00:07,100 --> 00:00:10,500\n第二句字幕\n");
    expect(srt).not.toContain("\n3\n");
  });

  it("computes non-overlapping timeline cues with xfade", () => {
    const { cues, totalDurationSec, effectiveTransSec } = computeTimelineCues(
      [
        { durationSec: 4, subtitle: "A" },
        { durationSec: 4, subtitle: "B" },
      ],
      "fade",
      0.35
    );
    expect(effectiveTransSec).toBeCloseTo(0.35, 3);
    expect(totalDurationSec).toBeCloseTo(7.65, 3);
    expect(cues).toHaveLength(2);
    expect(cues[0].endSec).toBeLessThan(cues[1].startSec);
  });

  it("expands intra-shot timestamped multi-line subtitles onto the episode timeline", () => {
    const { cues } = computeTimelineCues(
      [
        {
          durationSec: 10,
          subtitle: "[0.3-4.2] 第一句台词\n[4.6-9.1] 第二句台词",
        },
        {
          durationSec: 5,
          subtitle: "[0.5-3.5] 第二镜台词",
        },
      ],
      "none",
      0
    );
    expect(cues).toHaveLength(3);
    expect(cues[0]).toEqual({ startSec: 0.3, endSec: 4.2, text: "第一句台词" });
    expect(cues[1]).toEqual({ startSec: 4.6, endSec: 9.1, text: "第二句台词" });
    expect(cues[2].startSec).toBeCloseTo(10.5, 2);
    expect(cues[2].endSec).toBeCloseTo(13.5, 2);
    expect(cues[2].text).toBe("第二镜台词");
  });

  it("orders shots by storyboard order and finds active version from canvas", () => {
    const shots = [
      { id: "s2", name: "2" },
      { id: "s1", name: "1" },
      { id: "s3", name: "3" },
    ];
    const ordered = orderEpisodeShots(shots, {
      story: "",
      durationSec: 12,
      modeStrategy: "auto",
      characterIds: [],
      characterImageMap: {},
      styleHint: "",
      updatedAt: "",
      shots: [
        {
          id: "sb1",
          order: 1,
          title: "1",
          durationSec: 4,
          mode: "i2v",
          characterIds: [],
          imagePrompt: "a",
          videoPrompt: "b",
          subtitle: "",
          syncedShotId: "s1",
        },
        {
          id: "sb2",
          order: 2,
          title: "2",
          durationSec: 4,
          mode: "i2v",
          characterIds: [],
          imagePrompt: "a",
          videoPrompt: "b",
          subtitle: "",
          syncedShotId: "s2",
        },
      ],
    });
    expect(ordered.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);

    const activeMap = findActiveVersionByShotId({
      nodes: [
        { id: "n_s1", type: "shot", position: { x: 0, y: 0 }, data: { shotId: "s1" } },
        {
          id: "n_v1",
          type: "video",
          position: { x: 100, y: 0 },
          data: { activeVersionId: "gen_2" },
        },
      ],
      edges: [{ id: "e1", source: "n_s1", target: "n_v1" }],
    });
    expect(activeMap.get("s1")).toBe("gen_2");
  });
});

describe("ffmpeg stitch execution", () => {
  let tmpDir: string;
  let clip1: string;
  let clip2: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "storyloom-stitch-"));
    clip1 = path.join(tmpDir, "clip1.mp4");
    clip2 = path.join(tmpDir, "clip2.mp4");

    const makeClip = async (out: string, color: string, freq: number) => {
      const proc = Bun.spawn(
        [
          "ffmpeg",
          "-y",
          "-f",
          "lavfi",
          "-i",
          `color=c=${color}:s=320x180:d=1.5:r=24`,
          "-f",
          "lavfi",
          "-i",
          `sine=frequency=${freq}:duration=1.5`,
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-shortest",
          out,
        ],
        { stdout: "pipe", stderr: "pipe" }
      );
      const exit = await proc.exited;
      expect(exit).toBe(0);
    };

    await Promise.all([
      makeClip(clip1, "blue", 440),
      makeClip(clip2, "green", 660),
    ]);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("stitches with audio, xfade, and burned-in subtitles", async () => {
    const info1 = await probeClip(clip1);
    const info2 = await probeClip(clip2);
    const srtPath = path.join(tmpDir, "sub.srt");
    await Bun.write(
      srtPath,
      buildSrt([
        { startSec: 0.05, endSec: 1.1, text: "第一镜测试字幕" },
        { startSec: 1.25, endSec: 2.5, text: "第二镜测试字幕" },
      ])
    );

    const outPath = path.join(tmpDir, "out-audio.mp4");
    await runFfmpegStitch({
      clips: [
        {
          shotId: "s1",
          shotName: "1",
          subtitle: "第一镜测试字幕",
          generationId: "g1",
          assetId: "a1",
          filePath: clip1,
          ...info1,
        },
        {
          shotId: "s2",
          shotName: "2",
          subtitle: "第二镜测试字幕",
          generationId: "g2",
          assetId: "a2",
          filePath: clip2,
          ...info2,
        },
      ],
      outVideoPath: outPath,
      srtPath,
      muteAudio: false,
      burnSubtitles: true,
      transition: "fade",
      effectiveTransSec: 0.35,
    });

    const outInfo = await probeClip(outPath);
    expect(outInfo.hasAudio).toBe(true);
    expect(outInfo.durationSec).toBeGreaterThan(2.3);
    expect(outInfo.durationSec).toBeLessThan(2.9);
  });

  it("stitches muted video with hard cut", async () => {
    const info1 = await probeClip(clip1);
    const info2 = await probeClip(clip2);
    const outPath = path.join(tmpDir, "out-muted.mp4");

    await runFfmpegStitch({
      clips: [
        {
          shotId: "s1",
          shotName: "1",
          subtitle: "",
          generationId: "g1",
          assetId: "a1",
          filePath: clip1,
          ...info1,
        },
        {
          shotId: "s2",
          shotName: "2",
          subtitle: "",
          generationId: "g2",
          assetId: "a2",
          filePath: clip2,
          ...info2,
        },
      ],
      outVideoPath: outPath,
      srtPath: null,
      muteAudio: true,
      burnSubtitles: false,
      transition: "none",
      effectiveTransSec: 0,
    });

    const outInfo = await probeClip(outPath);
    expect(outInfo.hasAudio).toBe(false);
    expect(outInfo.durationSec).toBeGreaterThan(2.8);
  });
});
