import { describe, expect, test } from "bun:test";
import { formatLogLines, formatLogPrefix, formatLogTimestamp } from "./log";

describe("log formatting", () => {
  const fixedDate = new Date(2026, 11, 23, 17, 56, 47);

  test("formats timestamp and prefix", () => {
    expect(formatLogTimestamp(fixedDate)).toBe("2026-12-23 17:56:47");
    expect(formatLogPrefix("queue", fixedDate)).toBe(
      "[2026-12-23 17:56:47] [queue]"
    );
  });

  test("prefixes every non-empty line in multi-line chunks", () => {
    const chunk = [
      "[weights] Variant=int8_convrot (CUDA 13.0), modes=['i2v']...",
      "[weights] [1/5] Cached: a.safetensors\r",
      "",
      "  indented detail  ",
      "[comfyui] Server already running on 127.0.0.1:8188",
    ].join("\n");

    expect(formatLogLines("queue", chunk, fixedDate)).toBe(
      [
        "[2026-12-23 17:56:47] [queue] [weights] Variant=int8_convrot (CUDA 13.0), modes=['i2v']...",
        "[2026-12-23 17:56:47] [queue] [weights] [1/5] Cached: a.safetensors",
        "[2026-12-23 17:56:47] [queue]   indented detail",
        "[2026-12-23 17:56:47] [queue] [comfyui] Server already running on 127.0.0.1:8188",
      ].join("\n")
    );
  });

  test("returns empty string for blank input", () => {
    expect(formatLogLines("queue", "  \n\r\n  ", fixedDate)).toBe("");
  });
});
