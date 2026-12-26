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

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), "storyloom-cli-test-"));
    process.env.STORYLOOM_HOME = tempDir;
    dbCtx = await createDb(join(tempDir, "db.sqlite"));
    const app = createApp(dbCtx.db);
    appFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const parsed = new URL(url);
      return await app.request(parsed.pathname + parsed.search, init);
    }) as typeof fetch;
  });

  afterEach(() => {
    dbCtx.close();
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

  it("manages projects, episodes, storyboards via stdin, shots, and bundles", async () => {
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

    // Write episode storyboard metadata from stdin
    const storyboardPayload = {
      story: "Rainy night encounter",
      durationSec: 10,
      shotCount: 2,
      modeStrategy: "auto",
      characterIds: [],
      characterImageMap: {},
      styleHint: "",
      shots: [],
      updatedAt: new Date().toISOString(),
    };
    const setSb = await execCli(["episode", "storyboard", "set", epId], {
      stdin: JSON.stringify(storyboardPayload),
    });
    expect(setSb.code).toBe(0);

    // Create two shots with imagePrompt and reorder them
    const s1 = await execCli([
      "shot",
      "create",
      epId,
      "--name",
      "Opening",
      "--image-prompt",
      "Rainy street",
      "--prompt",
      "Slow pan across rainy street",
    ]);
    expect(s1.code).toBe(0);
    const s1Id = (JSON.parse(s1.out) as { id: string }).id;

    const s2 = await execCli(["shot", "create", epId, "--name", "Second"]);
    expect(s2.code).toBe(0);
    const s2Id = (JSON.parse(s2.out) as { id: string }).id;

    const reordered = await execCli(["shot", "reorder", epId, s2Id, s1Id]);
    expect(reordered.code).toBe(0);
    const reorderedShots = JSON.parse(reordered.out) as Array<{ id: string }>;
    expect(reorderedShots.map((s) => s.id)).toEqual([s2Id, s1Id]);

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
    expect(importedData.summary.shotsCreated).toBe(2);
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

  it("supports shot review status/note, filtered enqueue, generation discard/restore, and purge confirmation", async () => {
    const proj = JSON.parse(
      (await execCli(["project", "create", "--name", "Polish CLI"])).out
    ) as { id: string; episodes: Array<{ id: string }> };
    const epId = proj.episodes[0].id;

    const s1 = JSON.parse(
      (
        await execCli([
          "shot",
          "create",
          epId,
          "--name",
          "Shot 1",
          "--prompt",
          "Prompt 1",
          "--review-status",
          "ok",
        ])
      ).out
    ) as { id: string; reviewStatus: string };
    expect(s1.reviewStatus).toBe("ok");

    const s2 = JSON.parse(
      (
        await execCli([
          "shot",
          "create",
          epId,
          "--name",
          "Shot 2",
          "--prompt",
          "Prompt 2",
        ])
      ).out
    ) as { id: string };

    const upd = await execCli([
      "shot",
      "update",
      s2.id,
      "--review-status",
      "needs_rerun",
      "--review-note",
      "手部穿帮",
    ]);
    expect(upd.code).toBe(0);
    expect(JSON.parse(upd.out).reviewNote).toBe("手部穿帮");

    const filteredList = await execCli([
      "shot",
      "list",
      epId,
      "--review-status",
      "needs_rerun",
    ]);
    expect(filteredList.code).toBe(0);
    expect(
      (JSON.parse(filteredList.out) as Array<{ id: string }>).map((s) => s.id)
    ).toEqual([s2.id]);

    const enq = await execCli([
      "queue",
      "enqueue",
      "--episode",
      epId,
      "--filter",
      "needs_rerun",
    ]);
    expect(enq.code).toBe(0);
    const queued = (
      JSON.parse(enq.out) as { queued: Array<{ shotId: string; generationId: string }> }
    ).queued;
    expect(queued).toHaveLength(1);
    expect(queued[0].shotId).toBe(s2.id);

    const genId = queued[0].generationId;
    const disc = await execCli([
      "generation",
      "update",
      genId,
      "--discard",
      "--note",
      "作废原因",
    ]);
    expect(disc.code).toBe(0);
    expect(JSON.parse(disc.out).discardedAt).toBeTruthy();

    // purge-discarded requires confirmation in non-TTY without --yes
    const purgeDenied = await execCli([
      "generation",
      "purge-discarded",
      "--episode",
      epId,
    ]);
    expect(purgeDenied.code).toBe(3);

    const purgeOk = await execCli([
      "--yes",
      "generation",
      "purge-discarded",
      "--episode",
      epId,
    ]);
    expect(purgeOk.code).toBe(0);
    expect(JSON.parse(purgeOk.out).deletedCount).toBe(1);
  });
});
