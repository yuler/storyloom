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

  it("supports --dry-run on destructive commands, episode list, --no-* booleans, and variadic character reorder", async () => {
    const created = await execCli(["project", "create", "--name", "Agent CLI"]);
    expect(created.code).toBe(0);
    const proj = JSON.parse(created.out) as {
      id: string;
      episodes: Array<{ id: string }>;
    };
    const epId = proj.episodes[0].id;

    // episode list
    const epList = await execCli(["episode", "list", proj.id]);
    expect(epList.code).toBe(0);
    const episodes = JSON.parse(epList.out) as Array<{ id: string }>;
    expect(episodes).toHaveLength(1);
    expect(episodes[0].id).toBe(epId);

    // shot create & update with --mode-manual / --no-mode-manual and -f -
    const s1 = await execCli(
      [
        "shot",
        "create",
        epId,
        "--name",
        "S1",
        "--mode-manual",
        "--continue-from-prev",
        "-f",
        "-",
      ],
      { stdin: "Prompt from stdin\n" }
    );
    expect(s1.code).toBe(0);
    const shot1 = JSON.parse(s1.out) as {
      id: string;
      modeManual: boolean;
      continueFromPrev: boolean;
      prompt: string;
    };
    expect(shot1.modeManual).toBe(true);
    expect(shot1.continueFromPrev).toBe(true);
    expect(shot1.prompt).toBe("Prompt from stdin");

    const s1Upd = await execCli([
      "shot",
      "update",
      shot1.id,
      "--no-mode-manual",
      "--no-continue-from-prev",
    ]);
    expect(s1Upd.code).toBe(0);
    const shot1Upd = JSON.parse(s1Upd.out) as {
      modeManual: boolean;
      continueFromPrev: boolean;
    };
    expect(shot1Upd.modeManual).toBe(false);
    expect(shot1Upd.continueFromPrev).toBe(false);

    // --dry-run previews destructive delete with exit 0 and does not delete
    const dryDel = await execCli(["--dry-run", "shot", "delete", shot1.id]);
    expect(dryDel.code).toBe(0);
    const dryPayload = JSON.parse(dryDel.out) as {
      dryRun: boolean;
      action: string;
      target: string;
    };
    expect(dryPayload.dryRun).toBe(true);
    expect(dryPayload.action).toBe("shot delete");
    expect(dryPayload.target).toBe(shot1.id);

    const stillThere = await execCli(["shot", "list", epId]);
    expect((JSON.parse(stillThere.out) as unknown[]).length).toBe(1);

    // queue remove-task requires confirmation (exit 3) and supports --dry-run (exit 0)
    const rmDenied = await execCli(["queue", "remove-task", "tsk_fake"]);
    expect(rmDenied.code).toBe(3);
    const rmDry = await execCli(["--dry-run", "queue", "remove-task", "tsk_fake"]);
    expect(rmDry.code).toBe(0);
    expect(JSON.parse(rmDry.out).dryRun).toBe(true);

    // character reorder accepts variadic space-separated IDs
    const c1 = JSON.parse(
      (await execCli(["character", "create", "--name", "A"])).out
    ) as { id: string };
    const c2 = JSON.parse(
      (await execCli(["character", "create", "--name", "B"])).out
    ) as { id: string };
    const reorderSpace = await execCli(["character", "reorder", c2.id, c1.id]);
    expect(reorderSpace.code).toBe(0);
    const reorderCsv = await execCli(["character", "reorder", `${c1.id},${c2.id}`]);
    expect(reorderCsv.code).toBe(0);
  });

  it("replaces shot keyframes from --keyframes-file", async () => {
    const created = await execCli(["project", "create", "--name", "KF Demo"]);
    const epId = (JSON.parse(created.out) as { episodes: Array<{ id: string }> })
      .episodes[0].id;
    const shot = await execCli(["shot", "create", epId, "--mode", "i2v", "--image-prompt", "Old"]);
    const shotId = (JSON.parse(shot.out) as { id: string }).id;

    const keyframes = [
      { role: "first", prompt: "Desk wide shot" },
      { role: "middle", position: 40, prompt: "Same framing, he leans in" },
      { role: "last", prompt: "Same framing, he slumps" },
    ];
    const updated = await execCli(["shot", "update", shotId, "--keyframes-file", "-"], {
      stdin: JSON.stringify(keyframes),
    });
    expect(updated.code).toBe(0);
    const dto = JSON.parse(updated.out) as {
      imagePrompt: string;
      keyframePrompts: Array<{ role: string; position?: number; prompt: string }>;
    };
    expect(dto.imagePrompt).toBe("Desk wide shot");
    expect(dto.keyframePrompts.map((k) => k.role)).toEqual(["first", "middle", "last"]);
    expect(dto.keyframePrompts[1]).toMatchObject({ position: 40, prompt: keyframes[1].prompt });

    const invalid = await execCli(["shot", "update", shotId, "--keyframes-file", "-"], {
      stdin: JSON.stringify([{ role: "end", prompt: "x" }]),
    });
    expect(invalid.code).not.toBe(0);
    expect(invalid.err).toContain("--keyframes-file");
  });
});
