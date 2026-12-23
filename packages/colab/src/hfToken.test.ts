import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getHfToken } from "./hfToken";

let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("getHfToken", () => {
  test("prefers process env over .env files", () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "hf-token-"));
    writeFileSync(path.join(dir, ".env"), "HF_TOKEN=from-file\n");
    expect(getHfToken(dir, { HF_TOKEN: "from-process" })).toBe("from-process");
  });

  test("reads HF_TOKEN from repo .env when process env is empty", () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "hf-token-"));
    writeFileSync(path.join(dir, ".env"), "HF_TOKEN=\n");
    writeFileSync(path.join(dir, ".env.local"), 'HF_TOKEN="hf_local_token"\n');
    expect(getHfToken(dir, {})).toBe("hf_local_token");
  });

  test("returns undefined when no token is configured", () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "hf-token-"));
    writeFileSync(path.join(dir, ".env"), "HF_TOKEN=\n");
    expect(getHfToken(dir, {})).toBeUndefined();
  });
});
