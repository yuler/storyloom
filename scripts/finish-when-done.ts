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
const POLL_MS = Number(process.env.POLL_MS ?? 10_000);
const MAX_API_DOWN_MS = 5 * 60_000;
const MAX_START_ATTEMPTS = 5;

const log = (m: string) => console.log(`[finish ${new Date().toISOString()}] ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(path: string, init?: RequestInit) {
  return fetch(`${API}/api/queue${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
}

let finalizing = false;

async function finalize(reason: string) {
  if (finalizing) return;
  finalizing = true;
  log(`finalizing: ${reason}`);
  try {
    const r = await api("/session/stop", { method: "POST" });
    log(`stop colab session -> ${r.status}`);
  } catch (err) {
    log(`stop colab session failed: ${(err as Error).message}`);
  }
  log("done");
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

while (true) {
  let snap: QueueSnapshot;
  try {
    snap = (await (await api("")).json()) as QueueSnapshot;
    downSince = null;
  } catch (err) {
    downSince ??= Date.now();
    log(`api unreachable: ${(err as Error).message}`);
    if (Date.now() - downSince > MAX_API_DOWN_MS) await finalize("api down too long");
    else {
      await sleep(POLL_MS);
      continue;
    }
    break;
  }

  const pending = snap.tasks.filter((t) => t.status === "queued" || t.status === "running").length;
  const status = snap.session?.status ?? null;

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
