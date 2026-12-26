import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDryRunBackend, createDryRunState } from "@storyloom/colab";
import type { QueueSnapshot } from "@storyloom/shared";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";
import { Scheduler } from "./scheduler";

let tmpDir: string;
let ctx: DbContext;
const prevHome = process.env.STORYLOOM_HOME;

function makeScheduler(db: DbContext["db"]) {
  const dryState = createDryRunState({ balance: 50 });
  return new Scheduler(db, {
    defaultBudget: 5,
    defaultIdleTimeoutMin: 30,
    idleMinuteMs: 50,
    log: () => {},
    createBackend: ({ signal }) =>
      createDryRunBackend({
        signal,
        stepMs: 0,
        ffmpeg: false,
        state: dryState,
      }),
  });
}

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-autostop-"));
  process.env.STORYLOOM_HOME = tmpDir;
  ctx = await createDb();
});

afterAll(() => {
  ctx.close();
  if (prevHome === undefined) delete process.env.STORYLOOM_HOME;
  else process.env.STORYLOOM_HOME = prevHome;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("autoStopWhenDone preference", () => {
  it("defaults to on when unset, then survives a new scheduler recover", async () => {
    const scheduler = makeScheduler(ctx.db);
    await scheduler.recover();
    const app = createApp(ctx.db, { scheduler });
    const snap = (await (await app.request("/api/queue")).json()) as QueueSnapshot;
    expect(snap.autoStopWhenDone).toBe(true);
    scheduler.dispose();

    const restored = makeScheduler(ctx.db);
    await restored.recover();
    expect((await restored.snapshot()).autoStopWhenDone).toBe(true);
    restored.dispose();
  });

  it("remembers an explicit off across recover", async () => {
    const scheduler = makeScheduler(ctx.db);
    await scheduler.recover();
    await scheduler.setAutoStopWhenDone(false);
    scheduler.dispose();

    const restored = makeScheduler(ctx.db);
    await restored.recover();
    expect((await restored.snapshot()).autoStopWhenDone).toBe(false);
    restored.dispose();
  });
});
