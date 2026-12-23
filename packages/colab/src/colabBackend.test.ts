import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createColabBackend } from "./colabBackend";
import { AbortedError } from "./types";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "colab-backend-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeFakeColab(script: string): string {
  const bin = path.join(dir, "colab");
  writeFileSync(bin, script);
  chmodSync(bin, 0o755);
  return bin;
}

describe("createColabBackend allocate", () => {
  test("adopts an anonymous assignment if colab new times out after the VM exists", async () => {
    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
if [[ "$cmd" == "new" ]]; then
  echo "[colab] Creating session 'storyloom-run_x'..."
  exec sleep 30
fi
if [[ "$cmd" == "sessions" ]]; then
  echo "[?] gpu-a100-s-orphan | Hardware: A100 | Shape: STANDARD | Variant: GPU"
  exit 0
fi
echo "unexpected $cmd" >&2
exit 1
`);
    const logs: string[] = [];
    const storePath = path.join(dir, "sessions.json");
    const backend = createColabBackend({
      colabBin: bin,
      allocateTimeoutMs: 200,
      sessionStorePath: storePath,
      log: (line) => logs.push(line),
    });
    await backend.allocate("storyloom-run_x", "A100");
    const stored = JSON.parse(readFileSync(storePath, "utf-8"));
    expect(stored["storyloom-run_x"].endpoint).toBe("gpu-a100-s-orphan");
    expect(logs.some((l) => l.includes("Recovered assignment"))).toBe(true);
  });

  test("rethrows allocate failure when no session appeared", async () => {
    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
if [[ "$cmd" == "new" ]]; then
  echo "[colab] Backend returned HTTP 503 while allocating A100." >&2
  exit 1
fi
if [[ "$cmd" == "sessions" ]]; then
  echo "[colab] No active sessions found on server."
  exit 0
fi
exit 1
`);
    const backend = createColabBackend({
      colabBin: bin,
      allocateTimeoutMs: 5_000,
      sessionStorePath: path.join(dir, "sessions.json"),
    });
    await expect(backend.allocate("storyloom-run_x", "A100")).rejects.toThrow("HTTP 503");
  });

  test("stops a recovered assignment when allocate is aborted", async () => {
    const stopLog = path.join(dir, "stopped");
    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
if [[ "$cmd" == "new" ]]; then
  echo "[colab] Creating session 'storyloom-run_x'..."
  exec sleep 30
fi
if [[ "$cmd" == "sessions" ]]; then
  echo "[storyloom-run_x] gpu-a100-s-ok | Hardware: A100 | Shape: STANDARD | Variant: GPU"
  exit 0
fi
if [[ "$cmd" == "stop" ]]; then
  echo stop >> "${stopLog}"
  exit 0
fi
exit 1
`);
    const abort = new AbortController();
    const backend = createColabBackend({
      colabBin: bin,
      signal: abort.signal,
      allocateTimeoutMs: 5_000,
      sessionStorePath: path.join(dir, "sessions.json"),
    });
    const pending = backend.allocate("storyloom-run_x", "A100");
    setTimeout(() => abort.abort(), 50);
    await expect(pending).rejects.toBeInstanceOf(AbortedError);
    expect(readFileSync(stopLog, "utf-8")).toContain("stop");
  });
});
