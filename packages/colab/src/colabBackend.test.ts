import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createColabBackend, REMOTE_WORKER_FILES } from "./colabBackend";
import { getHfToken } from "./hfToken";
import { AbortedError, type RemoteInventory } from "./types";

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
  test("adopts a newly created anonymous assignment if colab new times out after the VM exists", async () => {
    const createdMarker = path.join(dir, "created");
    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
if [[ "$cmd" == "new" ]]; then
  echo "[colab] Creating session 'storyloom-run_x'..."
  touch "${createdMarker}"
  exec sleep 30
fi
if [[ "$cmd" == "sessions" ]]; then
  if [[ -f "${createdMarker}" ]]; then
    echo "[?] gpu-a100-s-orphan | Hardware: A100 | Shape: STANDARD | Variant: GPU"
  else
    echo "[colab] No active sessions found on server."
  fi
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
    const res = await backend.allocate("storyloom-run_x", "A100");
    expect(res?.recovered).toBe(true);
    expect(res?.sessionInfo).toMatchObject({
      endpoint: "gpu-a100-s-orphan",
      gpu: "A100",
      shape: "STANDARD",
      variant: "GPU",
    });
    const stored = JSON.parse(readFileSync(storePath, "utf-8"));
    expect(stored["storyloom-run_x"].endpoint).toBe("gpu-a100-s-orphan");
    expect(logs.some((l) => l.includes("Recovered assignment"))).toBe(true);
  });

  test("does not hijack a pre-existing unrelated [?] session when colab new fails", async () => {
    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
if [[ "$cmd" == "new" ]]; then
  echo "[colab] Backend returned HTTP 503." >&2
  exit 1
fi
if [[ "$cmd" == "sessions" ]]; then
  echo "[?] gpu-a100-s-user-notebook | Hardware: A100 | Shape: STANDARD | Variant: GPU"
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

describe("createColabBackend remote inventory & dedupe", () => {
  test("skips remote-cached refs/workers, re-uploads truncated refs, caches across instances, and clears on stop", async () => {
    const callsFile = path.join(dir, "calls.log");
    const refGood = path.join(dir, "good.png");
    const refTruncated = path.join(dir, "trunc.png");
    const refNew = path.join(dir, "new.png");
    writeFileSync(refGood, "good-image-bytes");
    writeFileSync(refTruncated, "full-image-bytes-here");
    writeFileSync(refNew, "brand-new-bytes");

    const workerHash = createHash("sha256")
      .update(readFileSync(REMOTE_WORKER_FILES[0].local))
      .digest("hex");
    const hfToken = getHfToken();
    const workerInventory: Record<string, string> = {
      // remote_worker.py matches; weights.py is missing and must be uploaded.
      "remote_worker.py": workerHash,
    };
    if (hfToken) {
      workerInventory["hf.env"] = createHash("sha256")
        .update(`HF_TOKEN=${hfToken}\n`)
        .digest("hex");
    }

    const remoteInventoryJson = JSON.stringify({
      refs: {
        "good.png": Buffer.byteLength("good-image-bytes"),
        // Truncated remote file (wrong byte size) must be re-uploaded.
        "trunc.png": 4,
      },
      worker: workerInventory,
      out: ["already.mp4"],
    });

    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
echo "$*" >> "${callsFile}"
if [[ "$cmd" == "exec" ]]; then
  cat >/dev/null
  echo '${remoteInventoryJson}'
  exit 0
fi
if [[ "$cmd" == "upload" || "$cmd" == "stop" ]]; then
  exit 0
fi
exit 1
`);

    const cache = new Map<string, RemoteInventory>();
    const backend1 = createColabBackend({
      colabBin: bin,
      inventoryCache: cache,
    });

    await backend1.prepare("s-cache", '{"shots":[]}', []);
    const upGood = await backend1.uploadRef("s-cache", {
      local: refGood,
      remote: "/content/h3_job/refs/good.png",
      name: "good.png",
      size: Buffer.byteLength("good-image-bytes"),
    });
    const upTrunc = await backend1.uploadRef("s-cache", {
      local: refTruncated,
      remote: "/content/h3_job/refs/trunc.png",
      name: "trunc.png",
      size: Buffer.byteLength("full-image-bytes-here"),
    });
    const upNew = await backend1.uploadRef("s-cache", {
      local: refNew,
      remote: "/content/h3_job/refs/new.png",
      name: "new.png",
      size: Buffer.byteLength("brand-new-bytes"),
    });

    expect(upGood).toBe(false);
    expect(upTrunc).toBe(true);
    expect(upNew).toBe(true);

    // Second backend instance sharing cache skips exec inventory + skips all refs & workers.
    const backend2 = createColabBackend({
      colabBin: bin,
      inventoryCache: cache,
    });
    await backend2.prepare("s-cache", '{"shots":[]}', []);
    expect(
      await backend2.uploadRef("s-cache", {
        local: refNew,
        remote: "/content/h3_job/refs/new.png",
        name: "new.png",
        size: Buffer.byteLength("brand-new-bytes"),
      })
    ).toBe(false);

    // remoteClipExists uses hydrated inventory without invoking `colab ls`.
    expect(await backend2.remoteClipExists("s-cache", "already.mp4")).toBe(true);
    expect(await backend2.remoteClipExists("s-cache", "missing.mp4")).toBe(false);

    const calls = readFileSync(callsFile, "utf-8").trim().split("\n");
    expect(calls.some((c) => c.startsWith("ls "))).toBe(false);
    // Only 1 exec call across both batches (inventory hydrated once).
    expect(calls.filter((c) => c.startsWith("exec "))).toHaveLength(1);
    // remote_worker.py was skipped; weights.py uploaded once; job.json uploaded twice.
    expect(calls.some((c) => c.includes("remote_worker.py"))).toBe(false);
    expect(calls.filter((c) => c.includes("weights.py"))).toHaveLength(1);
    expect(calls.filter((c) => c.includes("job.json"))).toHaveLength(2);
    expect(calls.some((c) => c.includes("good.png"))).toBe(false);
    expect(calls.filter((c) => c.includes("trunc.png"))).toHaveLength(1);
    expect(calls.filter((c) => c.includes("new.png"))).toHaveLength(1);

    // stop() clears the session's cache entry.
    await backend2.stop("s-cache");
    expect(cache.has("s-cache")).toBe(false);
  });
});

describe("createColabBackend phase polling & remoteClipExists via Contents REST", () => {
  test("launches with exec once, polls via colab download, streams incremental logs, strips sentinel, and handles transient errors", async () => {
    const callsFile = path.join(dir, "phase-calls.log");
    const countFile = path.join(dir, "poll-count");
    writeFileSync(countFile, "0");

    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
echo "$cmd" >> "${callsFile}"
if [[ "$cmd" == "exec" ]]; then
  cat >/dev/null
  echo "LAUNCHED"
  exit 0
fi
if [[ "$cmd" == "download" ]]; then
  # args: download -s <session> <remote_path> <local_path>
  local_path="$5"
  n=$(( $(cat "${countFile}") + 1 ))
  echo "$n" > "${countFile}"
  if [[ "$n" -eq 1 ]]; then
    printf '[render] Submitting s1\n' > "$local_path"
    exit 0
  elif [[ "$n" -eq 2 ]]; then
    echo "temporary 502" >&2
    exit 1
  elif [[ "$n" -eq 3 ]]; then
    printf '[render] Submitting s1\n[render] 50%%\n' > "$local_path"
    exit 0
  else
    printf '[render] Submitting s1\n[render] 50%%\n[render] Done s1\n\n__STORYLOOM_RC__=0\n' > "$local_path"
    exit 0
  fi
fi
exit 1
`);

    const logs: string[] = [];
    const backend = createColabBackend({
      colabBin: bin,
      pollSec: 0.01,
      log: (line) => logs.push(line),
    });

    await backend.phase("s-poll", "render", "s1");

    const calls = readFileSync(callsFile, "utf-8").trim().split("\n");
    expect(calls.filter((c) => c === "exec")).toHaveLength(1);
    expect(calls.filter((c) => c === "download")).toHaveLength(4);
    expect(logs).toContain("[render] Submitting s1");
    expect(logs).toContain("[render] 50%");
    expect(logs).toContain("[render] Done s1");
    expect(logs.some((l) => l.includes("poll transient error"))).toBe(true);
    expect(logs.some((l) => l.includes("__STORYLOOM_RC__"))).toBe(false);
  });

  test("throws when phase log sentinel reports non-zero exit code", async () => {
    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
if [[ "$cmd" == "exec" ]]; then
  cat >/dev/null
  echo "LAUNCHED"
  exit 0
fi
if [[ "$cmd" == "download" ]]; then
  printf 'CUDA OOM\n\n__STORYLOOM_RC__=137\n' > "$5"
  exit 0
fi
exit 1
`);

    const logs: string[] = [];
    const backend = createColabBackend({
      colabBin: bin,
      pollSec: 0.01,
      log: (line) => logs.push(line),
    });

    await expect(backend.phase("s-fail", "render", "s2")).rejects.toThrow(
      "Remote phase 'render_s2' exited with status 137"
    );
    expect(logs).toContain("CUDA OOM");
    expect(logs.some((l) => l.includes("__STORYLOOM_RC__"))).toBe(false);
  });

  test("remoteClipExists uses colab ls, matches exact filename, and returns false on missing out dir without retrying", async () => {
    const callsFile = path.join(dir, "ls-calls.log");
    const modeFile = path.join(dir, "ls-mode");
    writeFileSync(modeFile, "missing");

    const bin = writeFakeColab(`#!/usr/bin/env bash
set -euo pipefail
cmd="$1"
echo "$cmd" >> "${callsFile}"
if [[ "$cmd" == "ls" ]]; then
  mode=$(cat "${modeFile}")
  if [[ "$mode" == "missing" ]]; then
    echo "[colab] Error: File or directory not found: /content/h3_job/out"
    exit 1
  fi
  printf 's10.mp4\ns1.mp4\n'
  exit 0
fi
exit 1
`);

    const backend = createColabBackend({ colabBin: bin });

    // Missing out/ dir -> false on first attempt, no retries, no exec.
    expect(await backend.remoteClipExists("s-ls", "s1.mp4")).toBe(false);
    expect(readFileSync(callsFile, "utf-8").trim().split("\n")).toEqual(["ls"]);

    // Existing out/ dir -> exact filename matching.
    writeFileSync(modeFile, "present");
    expect(await backend.remoteClipExists("s-ls", "s1.mp4")).toBe(true);
    expect(await backend.remoteClipExists("s-ls", "s10.mp4")).toBe(true);
    expect(await backend.remoteClipExists("s-ls", "s2.mp4")).toBe(false);
    expect(await backend.remoteClipExists("s-ls", "s1")).toBe(false);
    expect(
      readFileSync(callsFile, "utf-8")
        .trim()
        .split("\n")
        .every((c) => c === "ls")
    ).toBe(true);
  });
});
