import { describe, expect, it } from "bun:test";
import {
  formatTimestampedSubtitles,
  getSubtitleMaxEndSec,
  hasSubtitleTimestamps,
  parseShotSubtitles,
  scaleTimestampedSubtitles,
} from "./subtitles";

describe("shot subtitle parser", () => {
  it("parses single plain line across full clip duration", () => {
    const cues = parseShotSubtitles("大家好，今天我们来聊聊控糖。", 5);
    expect(cues).toEqual([
      { startSec: 0, endSec: 5, text: "大家好，今天我们来聊聊控糖。" },
    ]);
    expect(hasSubtitleTimestamps("大家好")).toBe(false);
  });

  it("parses timestamped multi-line subtitles and clamps to clip duration", () => {
    const raw = "[0.2-3.8] 第一句台词\n[4.1-11.5] 第二句台词";
    expect(hasSubtitleTimestamps(raw)).toBe(true);
    const cues = parseShotSubtitles(raw, 10);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({ startSec: 0.2, endSec: 3.8, text: "第一句台词" });
    expect(cues[1]).toEqual({ startSec: 4.1, endSec: 10, text: "第二句台词" });
  });

  it("supports MM:SS.s format and resolves overlapping cues", () => {
    const raw = "[00:00.5-00:05.0] 第一句\n[00:04.0-00:08.0] 第二句";
    const cues = parseShotSubtitles(raw, 9);
    expect(cues[0].endSec).toBeLessThan(cues[1].startSec);
    expect(cues[1].startSec).toBeCloseTo(4.0, 2);
    expect(cues[1].endSec).toBeCloseTo(8.0, 2);
  });

  it("splits multi-line plain subtitles proportionally by character count", () => {
    const raw = "短句\n这是一句明显更长的第二句台词";
    const cues = parseShotSubtitles(raw, 10);
    expect(cues).toHaveLength(2);
    expect(cues[0].startSec).toBe(0);
    expect(cues[0].endSec).toBeLessThan(cues[1].startSec);
    expect(cues[1].endSec).toBeCloseTo(10, 2);
    expect(cues[1].endSec - cues[1].startSec).toBeGreaterThan(
      cues[0].endSec - cues[0].startSec
    );
  });

  it("formats timestamped subtitle cues cleanly", () => {
    expect(
      formatTimestampedSubtitles([
        { startSec: 0.2, endSec: 3.8, text: "第一句" },
        { startSec: 4, endSec: 8.5, text: "第二句" },
      ])
    ).toBe("[0.2-3.8] 第一句\n[4.0-8.5] 第二句");
  });

  it("reads max timestamp end and scales timestamped subtitles proportionally", () => {
    expect(getSubtitleMaxEndSec("纯文本无时间戳")).toBeNull();
    const raw = "[0.2-2.0] 第一句\n[2.2-4.0] 第二句";
    expect(getSubtitleMaxEndSec(raw)).toBe(4);
    expect(scaleTimestampedSubtitles(raw, 8)).toBe(
      "[0.4-4.0] 第一句\n[4.4-8.0] 第二句"
    );
    expect(scaleTimestampedSubtitles("纯文本无时间戳", 8)).toBe(
      "纯文本无时间戳"
    );
  });
});
