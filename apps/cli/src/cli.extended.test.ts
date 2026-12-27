import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../api/src/app";
import { createDb, type DbContext } from "../../api/src/db";
import { runCli } from "./program";

// Minimal 1x1 transparent PNG
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

describe("Storyloom CLI commands (character, project-asset, queue/session, stitch)", () => {
  let tempDir: string;
  let dbCtx: DbContext;
  let appFetch: typeof fetch;
  let samplePngPath: string;

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), "storyloom-cli-ext-test-"));
    process.env.STORYLOOM_HOME = tempDir;
    samplePngPath = join(tempDir, "sample.png");
    writeFileSync(samplePngPath, TINY_PNG);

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
      fetchImpl?: typeof fetch;
      promptConfirm?: (msg: string) => Promise<boolean>;
    } = {}
  ) {
    let out = "";
    let err = "";
    const code = await runCli({
      argv,
      apiUrl: "http://127.0.0.1:3001",
      isTTY: opts.isTTY ?? false,
      fetchImpl: opts.fetchImpl ?? appFetch,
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

  it("manages character CRUD, prompts, images, and delete confirmation / --dry-run", async () => {
    const created = await execCli([
      "character",
      "create",
      "--name",
      "Lin",
      "--summary",
      "Lead developer",
      "--description",
      "Wears glasses",
      "--voice-profile",
      "calm young male",
    ]);
    expect(created.code).toBe(0);
    const char = JSON.parse(created.out) as { id: string; name: string };
    expect(char.name).toBe("Lin");

    const listed = await execCli(["character", "list"]);
    expect(listed.code).toBe(0);
    expect((JSON.parse(listed.out) as Array<{ id: string }>).map((c) => c.id)).toEqual([
      char.id,
    ]);

    const got = await execCli(["character", "get", char.id]);
    expect(got.code).toBe(0);
    expect(JSON.parse(got.out).summary).toBe("Lead developer");

    const updated = await execCli([
      "character",
      "update",
      char.id,
      "--name",
      "Xiao Lin",
      "--summary",
      "Senior engineer",
    ]);
    expect(updated.code).toBe(0);
    expect(JSON.parse(updated.out).name).toBe("Xiao Lin");

    // character prompt set via --prompt and via stdin
    const setPrompt = await execCli([
      "character",
      "prompt",
      "set",
      char.id,
      "--kind",
      "portrait",
      "--prompt",
      "Studio portrait of Xiao Lin",
      "--label",
      "Main Portrait",
    ]);
    expect(setPrompt.code).toBe(0);
    const afterPrompt = JSON.parse(setPrompt.out) as {
      geminiPrompts: { items: Array<{ kind: string; prompt: string; label: string }> };
    };
    expect(afterPrompt.geminiPrompts.items).toEqual([
      expect.objectContaining({
        kind: "portrait",
        label: "Main Portrait",
        prompt: "Studio portrait of Xiao Lin",
      }),
    ]);

    // character image add / update / delete
    const addedImg = await execCli([
      "character",
      "image",
      "add",
      char.id,
      samplePngPath,
      "--kind",
      "portrait",
      "--label",
      "Front",
      "--default",
    ]);
    expect(addedImg.code).toBe(0);
    const charWithImg = JSON.parse(addedImg.out) as {
      images: Array<{ id: string; label: string; kind: string }>;
    };
    expect(charWithImg.images).toHaveLength(1);
    const img = charWithImg.images[0]!;
    expect(img.label).toBe("Front");
    expect(img.kind).toBe("portrait");

    const updatedImg = await execCli([
      "character",
      "image",
      "update",
      char.id,
      img.id,
      "--label",
      "Front v2",
      "--kind",
      "real",
    ]);
    expect(updatedImg.code).toBe(0);
    const charAfterUpd = JSON.parse(updatedImg.out) as {
      images: Array<{ id: string; label: string; kind: string }>;
    };
    expect(charAfterUpd.images[0]).toMatchObject({
      id: img.id,
      label: "Front v2",
      kind: "real",
    });

    const delImgDenied = await execCli(["character", "image", "delete", char.id, img.id]);
    expect(delImgDenied.code).toBe(3);

    const delImgOk = await execCli([
      "--yes",
      "character",
      "image",
      "delete",
      char.id,
      img.id,
    ]);
    expect(delImgOk.code).toBe(0);

    // character delete: --dry-run, confirmation required, then --yes
    const dryDel = await execCli(["--dry-run", "character", "delete", char.id]);
    expect(dryDel.code).toBe(0);
    expect(JSON.parse(dryDel.out)).toMatchObject({
      dryRun: true,
      action: "character delete",
      target: char.id,
    });

    const delDenied = await execCli(["character", "delete", char.id]);
    expect(delDenied.code).toBe(3);

    const delOk = await execCli(["--yes", "character", "delete", char.id]);
    expect(delOk.code).toBe(0);

    const listAfter = await execCli(["character", "list"]);
    expect(JSON.parse(listAfter.out)).toEqual([]);
  });

  it("manages project-asset CRUD and image upload / set-default / delete", async () => {
    const proj = JSON.parse(
      (await execCli(["project", "create", "--name", "Asset Project"])).out
    ) as { id: string };

    const created = await execCli([
      "project-asset",
      "create",
      proj.id,
      "--name",
      "Cyber Alley",
      "--kind",
      "scene",
      "--description",
      "Neon wet street",
      "--image-prompt",
      "Wide shot of neon alley at night",
    ]);
    expect(created.code).toBe(0);
    const asset = JSON.parse(created.out) as { id: string; kind: string; name: string };
    expect(asset).toMatchObject({ kind: "scene", name: "Cyber Alley" });

    const listed = await execCli([
      "project-asset",
      "list",
      proj.id,
      "--missing-first",
    ]);
    expect(listed.code).toBe(0);
    expect((JSON.parse(listed.out) as Array<{ id: string }>).map((a) => a.id)).toEqual([
      asset.id,
    ]);

    const got = await execCli(["project-asset", "get", asset.id]);
    expect(got.code).toBe(0);
    expect(JSON.parse(got.out).imagePrompt).toBe("Wide shot of neon alley at night");

    const updated = await execCli([
      "project-asset",
      "update",
      asset.id,
      "--name",
      "Retro Phone",
      "--kind",
      "prop",
    ]);
    expect(updated.code).toBe(0);
    expect(JSON.parse(updated.out)).toMatchObject({
      name: "Retro Phone",
      kind: "prop",
    });

    // Upload two images and switch default
    const up1 = await execCli([
      "project-asset",
      "image",
      "upload",
      asset.id,
      samplePngPath,
      "--label",
      "Angle A",
    ]);
    expect(up1.code).toBe(0);
    const img1 = JSON.parse(up1.out) as { id: string; isDefault: boolean };
    expect(img1.isDefault).toBe(true);

    const up2 = await execCli([
      "project-asset",
      "image",
      "upload",
      asset.id,
      samplePngPath,
      "--label",
      "Angle B",
      "--no-default",
    ]);
    expect(up2.code).toBe(0);
    const img2 = JSON.parse(up2.out) as { id: string; isDefault: boolean };
    expect(img2.isDefault).toBe(false);

    const setDef = await execCli([
      "project-asset",
      "image",
      "set-default",
      asset.id,
      img2.id,
    ]);
    expect(setDef.code).toBe(0);

    const afterDef = JSON.parse(
      (await execCli(["project-asset", "get", asset.id])).out
    ) as { images: Array<{ id: string; isDefault: boolean }> };
    expect(afterDef.images.find((i) => i.id === img2.id)?.isDefault).toBe(true);

    // Delete first image with confirmation check
    expect(
      (await execCli(["project-asset", "image", "delete", asset.id, img1.id])).code
    ).toBe(3);
    expect(
      (await execCli(["--yes", "project-asset", "image", "delete", asset.id, img1.id]))
        .code
    ).toBe(0);

    // Delete project asset
    expect(
      (await execCli(["--dry-run", "project-asset", "delete", asset.id])).code
    ).toBe(0);
    expect((await execCli(["project-asset", "delete", asset.id])).code).toBe(3);
    expect((await execCli(["--yes", "project-asset", "delete", asset.id])).code).toBe(0);

    const remaining = JSON.parse(
      (await execCli(["project-asset", "list", proj.id])).out
    ) as unknown[];
    expect(remaining).toEqual([]);
  });

  it("manages queue status/enqueue/remove-task/clear-finished and session auto-stop/stop", async () => {
    const proj = JSON.parse(
      (await execCli(["project", "create", "--name", "Queue Project"])).out
    ) as { id: string; episodes: Array<{ id: string }> };
    const epId = proj.episodes[0]!.id;

    const shot = JSON.parse(
      (
        await execCli([
          "shot",
          "create",
          epId,
          "--name",
          "Render Shot",
          "--prompt",
          "Camera pans left",
        ])
      ).out
    ) as { id: string };

    const statusBefore = await execCli(["queue", "status"]);
    expect(statusBefore.code).toBe(0);
    expect(JSON.parse(statusBefore.out)).toHaveProperty("tasks");

    const enqueued = await execCli(["queue", "enqueue", "--shots", shot.id]);
    expect(enqueued.code).toBe(0);
    const queued = JSON.parse(enqueued.out) as {
      queued: Array<{ taskId: string; shotId: string }>;
    };
    expect(queued.queued).toHaveLength(1);
    const taskId = queued.queued[0]!.taskId;

    // remove-task requires confirmation and works with --yes
    expect((await execCli(["queue", "remove-task", taskId])).code).toBe(3);
    const removed = await execCli(["--yes", "queue", "remove-task", taskId]);
    expect(removed.code).toBe(0);

    const cleared = await execCli(["queue", "clear-finished"]);
    expect(cleared.code).toBe(0);
    expect(typeof JSON.parse(cleared.out).cleared).toBe("number");

    // session auto-stop on / off / invalid
    const autoOn = await execCli(["session", "auto-stop", "on"]);
    expect(autoOn.code).toBe(0);
    expect(JSON.parse(autoOn.out)).toMatchObject({
      ok: true,
      autoStopWhenDone: true,
    });

    const autoOff = await execCli(["session", "auto-stop", "off"]);
    expect(autoOff.code).toBe(0);
    expect(JSON.parse(autoOff.out)).toMatchObject({
      ok: true,
      autoStopWhenDone: false,
    });

    const autoInvalid = await execCli(["session", "auto-stop", "maybe"]);
    expect(autoInvalid.code).toBe(1);

    // session stop confirmation & --dry-run
    const stopDenied = await execCli(["session", "stop"]);
    expect(stopDenied.code).toBe(3);
    expect(stopDenied.err).toContain("CONFIRMATION_REQUIRED");

    const stopDry = await execCli(["--dry-run", "session", "stop"]);
    expect(stopDry.code).toBe(0);
    expect(JSON.parse(stopDry.out)).toMatchObject({
      dryRun: true,
      action: "session stop",
    });
  });

  it("handles episode stitch validation and request payload serialization, plus API error exit codes", async () => {
    const proj = JSON.parse(
      (await execCli(["project", "create", "--name", "Stitch Project"])).out
    ) as { id: string; episodes: Array<{ id: string }> };
    const epId = proj.episodes[0]!.id;

    // Real API returns 400 when episode has no rendered clips
    const emptyStitch = await execCli(["episode", "stitch", epId]);
    expect(emptyStitch.code).toBe(1);
    expect(emptyStitch.err).toContain("API 400");

    // Verify full CLI flag serialization against mocked stitch endpoint
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> | undefined;
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      return new Response(
        JSON.stringify({
          id: "exp_1",
          episodeId: epId,
          assetUrl: "/api/assets/exp_1/file",
          shotCount: 2,
          durationSec: 10,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const mockedStitch = await execCli(
      [
        "episode",
        "stitch",
        epId,
        "--transition",
        "cut",
        "--transition-sec",
        "0.4",
        "--burn-subtitles",
        "--subtitle-preset",
        "minimal",
        "--subtitle-scale",
        "1.1",
        "--subtitle-margin",
        "10",
        "--mute",
      ],
      { fetchImpl: mockFetch }
    );
    expect(mockedStitch.code).toBe(0);
    expect(capturedUrl).toBe(`http://127.0.0.1:3001/api/episodes/${epId}/stitch`);
    expect(capturedBody).toEqual({
      transition: "none",
      transitionSec: 0.4,
      burnSubtitles: true,
      muteAudio: true,
      subtitleStyle: {
        preset: "minimal",
        fontScale: 1.1,
        marginBottomPct: 10,
      },
    });
    expect(JSON.parse(mockedStitch.out)).toMatchObject({ id: "exp_1", shotCount: 2 });

    // Network unreachable -> exit code 2
    const unreachable = await execCli(["health"], {
      fetchImpl: (async () => {
        throw new TypeError("connect ECONNREFUSED");
      }) as unknown as typeof fetch,
    });
    expect(unreachable.code).toBe(2);
    expect(unreachable.err).toContain("Cannot reach Storyloom API");
  });
});
