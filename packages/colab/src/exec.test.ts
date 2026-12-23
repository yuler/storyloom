import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { exec, execRetry } from "./exec";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "colab-exec-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeFakeBin(script: string): string {
  const bin = path.join(dir, "fake-colab");
  writeFileSync(bin, script);
  chmodSync(bin, 0o755);
  return bin;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("exec connection-lost fail-fast", () => {
  test("kills a hung process as soon as stderr reports Connection was lost", async () => {
    const pidFile = path.join(dir, "pid");
    const bin = writeFakeBin(`#!/usr/bin/env bash
echo $$ > "${pidFile}"
echo 'RuntimeError: Connection was lost.' >&2
exec sleep 20
`);
    const started = Date.now();
    await expect(exec([bin], { timeoutMs: 8_000 })).rejects.toThrow(/Connection was lost/);
    expect(Date.now() - started).toBeLessThan(2_000);
    const pid = Number(readFileSync(pidFile, "utf-8").trim());
    expect(pidAlive(pid)).toBe(false);
  });

  test("retries immediately after a hung connection-lost exec", async () => {
    const attempts = path.join(dir, "attempts");
    writeFileSync(attempts, "0");
    const bin = writeFakeBin(`#!/usr/bin/env bash
n=$(cat "${attempts}")
n=$((n + 1))
echo "$n" > "${attempts}"
if [[ "$n" == "1" ]]; then
  echo 'RuntimeError: Connection was lost.' >&2
  exec sleep 20
fi
echo recovered
`);
    const started = Date.now();
    const result = await execRetry([bin], {
      timeoutMs: 8_000,
      retries: 3,
      baseDelayMs: 10,
    });
    expect(result.stdout.trim()).toBe("recovered");
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(readFileSync(attempts, "utf-8").trim()).toBe("2");
  });
});

describe("exec timeout", () => {
  test("SIGKILLs a process that ignores SIGTERM when the timeout hits", async () => {
    const pidFile = path.join(dir, "pid");
    const bin = writeFakeBin(`#!/usr/bin/env bash
trap '' TERM
echo $$ > "${pidFile}"
echo started
exec sleep 20
`);
    const started = Date.now();
    await expect(exec([bin], { timeoutMs: 400 })).rejects.toThrow(/timed out after 400ms/);
    expect(Date.now() - started).toBeLessThan(2_000);
    const pid = Number(readFileSync(pidFile, "utf-8").trim());
    expect(pidAlive(pid)).toBe(false);
  });
});
