import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../api/src/app";
import { createDb, type DbContext } from "../../api/src/db";
import { runCli } from "./program";

describe("Storyloom CLI", () => {
  let tempDir: string;
  let dbCtx: DbContext;
  let appFetch: typeof fetch;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "storyloom-cli-test-"));
    process.env.STORYLOOM_HOME = tempDir;
    dbCtx = createDb(join(tempDir, "db.sqlite"));
    const app = createApp(dbCtx.db);
    appFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const parsed = new URL(url);
      return await app.request(parsed.pathname + parsed.search, init);
    }) as typeof fetch;
  });

  afterEach(() => {
    dbCtx.sqlite.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  async function execCli(
    argv: string[],
    opts: {
      isTTY?: boolean;
      stdin?: string;
      promptConfirm?: (msg: string) => Promise<boolean>;
    } = {}
  ) {
    let out = "";
    let err = "";
    const code = await runCli({
      argv,
      apiUrl: "http://127.0.0.1:3001",
      isTTY: opts.isTTY ?? false,
      fetchImpl: appFetch,
      writeOut: (s) => {
        out += s;
      },
      writeErr: (s) => {
        err += s;
      },
      readStdin: async () => opts.stdin ?? "",
      promptConfirm: opts.promptConfirm ?? (async () => false),
    });
    return { code, out, err };
  }

  it("outputs JSON automatically in non-TTY and human summary in TTY", async () => {
    const jsonRes = await execCli(["health"], { isTTY: false });
    expect(jsonRes.code).toBe(0);
    expect(JSON.parse(jsonRes.out).ok).toBe(true);

    const ttyRes = await execCli(["health"], { isTTY: true });
    expect(ttyRes.code).toBe(0);
    expect(ttyRes.out).toContain("API OK");

    const forcedJsonRes = await execCli(["--json", "health"], { isTTY: true });
    expect(forcedJsonRes.code).toBe(0);
    expect(JSON.parse(forcedJsonRes.out).ok).toBe(true);
  });

  it("manages projects, episodes, storyboards via stdin, and sync-canvas", async () => {
    const created = await execCli([
      "project",
      "create",
      "--name",
      "CLI Demo",
      "--style-prefix",
      "2D anime",
    ]);
    expect(created.code).toBe(0);
    const proj = JSON.parse(created.out) as {
      id: string;
      episodes: Array<{ id: string }>;
    };
    const epId = proj.episodes[0].id;

    // Write storyboard from stdin (no existing shots -> no confirmation needed)
    const storyboardPayload = {
      story: "Rainy night encounter",
      durationSec: 10,
      shotCount: 2,
      modeStrategy: "auto",
      characterIds: [],
      characterImageMap: {},
      styleHint: "",
      shots: [
        {
          id: "sb_1",
          order: 1,
          title: "Opening",
          durationSec: 5,
          mode: "i2v",
          characterIds: [],
          imagePrompt: "Rainy street",
          videoPrompt: "Slow pan across rainy street",
          subtitle: "It was a rainy night.",
        },
      ],
      updatedAt: new Date().toISOString(),
    };
    const setSb = await execCli(["episode", "storyboard", "set", epId], {
      stdin: JSON.stringify(storyboardPayload),
    });
    expect(setSb.code).toBe(0);

    // Overwriting existing storyboard without --yes fails in non-TTY
    const overwriteDenied = await execCli(
      ["episode", "storyboard", "set", epId],
      { stdin: JSON.stringify(storyboardPayload) }
    );
    expect(overwriteDenied.code).toBe(3);
    expect(overwriteDenied.err).toContain("CONFIRMATION_REQUIRED");

    // With --yes it succeeds
    const overwriteAllowed = await execCli(
      ["--yes", "episode", "storyboard", "set", epId],
      { stdin: JSON.stringify(storyboardPayload) }
    );
    expect(overwriteAllowed.code).toBe(0);

    // First sync-canvas (no existing shots -> no confirmation needed)
    const sync1 = await execCli([
      "episode",
      "sync-canvas",
      epId,
      "--mode",
      "replace",
    ]);
    expect(sync1.code).toBe(0);
    const sync1Json = JSON.parse(sync1.out) as {
      createdShots: Array<{ id: string }>;
    };
    expect(sync1Json.createdShots).toHaveLength(1);

    // Second replace: the shot is still in the draft, nothing is deleted -> no confirmation
    const syncAgain = await execCli([
      "episode",
      "sync-canvas",
      epId,
      "--mode",
      "replace",
    ]);
    expect(syncAgain.code).toBe(0);
    expect(JSON.parse(syncAgain.out).episode.shots).toHaveLength(1);

    // A shot outside the draft with no video would be deleted -> refused without --yes
    const extra = await execCli(["shot", "create", epId, "--name", "extra"]);
    expect(extra.code).toBe(0);
    const syncDenied = await execCli([
      "episode",
      "sync-canvas",
      epId,
      "--mode",
      "replace",
    ]);
    expect(syncDenied.code).toBe(3);
    expect(syncDenied.err).toContain("CONFIRMATION_REQUIRED");
    expect(syncDenied.err).toContain("extra");

    // Append mode does not require confirmation
    const syncAppend = await execCli([
      "episode",
      "sync-canvas",
      epId,
      "--mode",
      "append",
    ]);
    expect(syncAppend.code).toBe(0);
    expect(JSON.parse(syncAppend.out).episode.shots).toHaveLength(3);

    // Export episode bundle to .zip and re-import as a new episode
    const zipPath = join(tempDir, "ep-bundle.zip");
    const exported = await execCli([
      "episode",
      "export-bundle",
      epId,
      "-o",
      zipPath,
    ]);
    expect(exported.code).toBe(0);
    expect(JSON.parse(exported.out).bytes).toBeGreaterThan(0);

    const imported = await execCli([
      "episode",
      "import-bundle",
      proj.id,
      zipPath,
    ]);
    expect(imported.code).toBe(0);
    const importedData = JSON.parse(imported.out) as {
      episode: { id: string };
      summary: { episodeName: string; shotsCreated: number };
    };
    expect(importedData.episode.id).not.toBe(epId);
    expect(importedData.summary.shotsCreated).toBe(3);
  });

  it("enforces confirmation for delete in both non-TTY and interactive TTY", async () => {
    const created = await execCli(["project", "create", "--name", "Delete Me"]);
    const proj = JSON.parse(created.out) as { id: string };

    // Non-TTY without --yes -> refused
    const denied = await execCli(["project", "delete", proj.id], {
      isTTY: false,
    });
    expect(denied.code).toBe(3);
    expect(denied.err).toContain("CONFIRMATION_REQUIRED");

    // Interactive TTY where user answers N -> cancelled
    const cancelled = await execCli(["project", "delete", proj.id], {
      isTTY: true,
      promptConfirm: async () => false,
    });
    expect(cancelled.code).toBe(1);
    expect(cancelled.err).toContain("Cancelled");

    // Interactive TTY where user answers Y -> deleted
    const confirmed = await execCli(["project", "delete", proj.id], {
      isTTY: true,
      promptConfirm: async () => true,
    });
    expect(confirmed.code).toBe(0);

    // Verify project is gone
    const list = await execCli(["project", "list"]);
    expect(JSON.parse(list.out)).toEqual([]);
  });
});
