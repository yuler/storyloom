#!/usr/bin/env bun
/**
 * Watch the render queue; once every task is done, stop the Colab session.
 *
 *   bun scripts/finish-when-done.ts
 *
 * Env: API_URL (default http://127.0.0.1:17321), POLL_MS (default 10000).
 */
import type { QueueSnapshot } from "@storyloom/shared";

const API = process.env.API_URL ?? `http://127.0.0.1:${process.env.STORYLOOM_API_PORT?.trim() || "17321"}`;
const RAW_POLL_MS = Number(process.env.POLL_MS ?? 10_000);
const POLL_MS = Number.isFinite(RAW_POLL_MS) && RAW_POLL_MS >= 1000 ? RAW_POLL_MS : 10_000;
const MAX_API_DOWN_MS = 5 * 60_000;
const MAX_START_ATTEMPTS = 5;

const log = (m: string) => console.log(`[finish ${new Date().toISOString()}] ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(path: string, init?: RequestInit) {
  return fetch(`${API}/api/queue${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
}

async function stopViaColabCliFallback() {
  const bin = process.env.COLAB_BIN || "colab";
  try {
    const listProc = Bun.spawn([bin, "sessions"], { stdout: "pipe", stderr: "pipe" });
    const [stdout, exitCode] = await Promise.all([
      new Response(listProc.stdout).text(),
      listProc.exited,
    ]);
    if (exitCode !== 0) return;
    for (const line of stdout.split("\n")) {
      const m = line.trim().match(/^\[(storyloom-[^\]]+)\]/);
      if (!m) continue;
      const name = m[1];
      log(`fallback: stopping ${name} via colab CLI`);
      const stopProc = Bun.spawn([bin, "stop", "-s", name], { stdout: "ignore", stderr: "pipe" });
      await stopProc.exited;
    }
  } catch (err) {
    log(`colab CLI fallback failed: ${(err as Error).message}`);
  }
}

let finalizePromise: Promise<void> | null = null;

function finalize(reason: string): Promise<void> {
  if (finalizePromise) return finalizePromise;
  finalizePromise = (async () => {
    log(`finalizing: ${reason}`);
    let stopped = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const r = await api("/session/stop", { method: "POST" });
        log(`stop colab session (attempt ${attempt}) -> ${r.status}`);
        if (r.ok || r.status === 409) {
          stopped = true;
          break;
        }
      } catch (err) {
        log(`stop colab session attempt ${attempt} failed: ${(err as Error).message}`);
      }
      if (attempt < 3) await sleep(3_000);
    }
    if (!stopped) {
      await stopViaColabCliFallback();
    }
    log("done");
  })();
  return finalizePromise;
}

for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(sig, () => {
    finalize(`received ${sig}`)
      .catch((err) => log(`finalize failed: ${(err as Error).message}`))
      .finally(() => process.exit(0));
  });
}

let downSince: number | null = null;
let starts = 0;
let lastPending: number | null = null;

while (true) {
  let snap: QueueSnapshot;
  try {
    const res = await api("");
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    snap = (await res.json()) as QueueSnapshot;
    if (!snap || !Array.isArray(snap.tasks)) {
      throw new Error("Invalid queue snapshot payload");
    }
    downSince = null;
  } catch (err) {
    downSince ??= Date.now();
    log(`api unreachable: ${(err as Error).message}`);
    if (Date.now() - downSince > MAX_API_DOWN_MS) {
      await finalize("api down too long");
      break;
    }
    await sleep(POLL_MS);
    continue;
  }

  const pending = snap.tasks.filter((t) => t.status === "queued" || t.status === "running").length;
  const status = snap.session?.status ?? null;
  if (status === "rendering" || (lastPending !== null && pending < lastPending)) {
    starts = 0;
  }
  lastPending = pending;

  if (pending === 0 && status !== "creating" && status !== "rendering") {
    await finalize("all tasks finished");
    break;
  }
  if (!snap.session) {
    await finalize(`session gone with ${pending} task(s) pending`);
    break;
  }
  if (status === "ready" && pending > 0) {
    if (starts >= MAX_START_ATTEMPTS) {
      await finalize(`render did not progress after ${starts} starts`);
      break;
    }
    starts += 1;
    const r = await api("/start", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    log(`session ready with ${pending} queued; start #${starts} -> ${r.status}`);
  }
  await sleep(POLL_MS);
}
