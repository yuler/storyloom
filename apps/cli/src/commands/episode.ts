import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  findShotIdsWithManualVideo,
  type CanvasEdge,
  type CanvasNode,
  type ImportEpisodeBundleResult,
} from "@storyloom/shared";
import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import {
  emitResult,
  parseCsv,
  parseOptionalInt,
  parseOptionalNumber,
  readJsonInput,
  readTextInput,
} from "../io";

interface EpisodeInfo {
  id: string;
  projectId: string;
  name: string;
  shots?: Array<{ id: string; name?: string }>;
  canvas?: { nodes?: CanvasNode[]; edges?: CanvasEdge[] };
  storyboard?: { shots?: Array<{ syncedShotId?: string | null }> } | null;
}

export function registerEpisodeCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const episode = program
    .command("episode")
    .description("Manage episodes, storyboards, canvas, subtitles, and stitching");

  episode
    .command("get <id>")
    .description("Get episode details including shots, canvas, and storyboard")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<EpisodeInfo>(`/api/episodes/${id}`);
      emitResult(rt, data);
    });

  episode
    .command("create <projectId>")
    .description("Create a new episode under a project")
    .requiredOption("--name <name>", "Episode name")
    .option("--defaults <file>", "Video defaults JSON file or '-' for stdin")
    .action(async (projectId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { name: opts.name };
      if (opts.defaults !== undefined) {
        body.defaults = await readJsonInput(rt, opts.defaults);
      }
      const data = await api.post<EpisodeInfo>(
        `/api/projects/${projectId}/episodes`,
        body
      );
      emitResult(rt, data, () => `Created episode ${data.id} (${data.name})`);
    });

  episode
    .command("update <id>")
    .description("Update episode name, sort order, or default parameters")
    .option("--name <name>", "Episode name")
    .option("--sort-order <n>", "Sort order integer")
    .option("--defaults <file>", "Video defaults JSON file or '-' for stdin")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.name !== undefined) body.name = opts.name;
      const sortOrder = parseOptionalInt(opts.sortOrder, "--sort-order");
      if (sortOrder !== undefined) body.sortOrder = sortOrder;
      if (opts.defaults !== undefined) {
        body.defaults = await readJsonInput(rt, opts.defaults);
      }
      const data = await api.patch<EpisodeInfo>(`/api/episodes/${id}`, body);
      emitResult(rt, data, () => `Updated episode ${data.id} (${data.name})`);
    });

  episode
    .command("delete <id>")
    .description("Permanently delete an episode and its shots")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      let summary = `Permanently delete episode ${id} and all its shots.`;
      try {
        const existing = await api.get<EpisodeInfo>(`/api/episodes/${id}`);
        summary = `Permanently delete episode "${existing.name}" (${id}) with ${existing.shots?.length ?? 0} shot(s).`;
      } catch {
        // Use generic summary
      }
      await requireConfirmation(rt, {
        action: "episode delete",
        target: id,
        summary,
      });
      const data = await api.delete<{ ok: boolean }>(`/api/episodes/${id}`);
      emitResult(rt, data, () => `Deleted episode ${id}`);
    });

  // --- canvas ---
  const canvas = episode.command("canvas").description("Read or overwrite episode canvas");

  canvas
    .command("get <episodeId>")
    .description("Get episode canvas JSON (nodes, edges, viewport)")
    .action(async (episodeId: string) => {
      const { rt, api } = getCtx();
      const ep = await api.get<EpisodeInfo>(`/api/episodes/${episodeId}`);
      emitResult(rt, ep.canvas ?? { nodes: [], edges: [] });
    });

  canvas
    .command("set <episodeId>")
    .description("Overwrite episode canvas JSON from --file or stdin")
    .option("-f, --file <path>", "JSON file path or '-' for stdin")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const payload = await readJsonInput(rt, opts.file);
      let summary = `Overwrite entire canvas for episode ${episodeId}.`;
      try {
        const existing = await api.get<EpisodeInfo>(`/api/episodes/${episodeId}`);
        const nCount = existing.canvas?.nodes?.length ?? 0;
        const eCount = existing.canvas?.edges?.length ?? 0;
        if (nCount > 0 || eCount > 0) {
          summary = `Overwrite existing canvas for "${existing.name}" (${nCount} nodes, ${eCount} edges).`;
        }
      } catch {
        // Use generic summary
      }
      await requireConfirmation(rt, {
        action: "episode canvas set",
        target: episodeId,
        summary,
      });
      const data = await api.put(`/api/episodes/${episodeId}/canvas`, payload);
      emitResult(rt, data, () => `Updated canvas for episode ${episodeId}`);
    });

  // --- storyboard ---
  const storyboard = episode
    .command("storyboard")
    .description("Read, overwrite, or AI-generate episode storyboard");

  storyboard
    .command("get <episodeId>")
    .description("Get episode storyboard draft JSON")
    .action(async (episodeId: string) => {
      const { rt, api } = getCtx();
      const ep = await api.get<EpisodeInfo>(`/api/episodes/${episodeId}`);
      emitResult(rt, ep.storyboard ?? null);
    });

  storyboard
    .command("set <episodeId>")
    .description("Overwrite episode storyboard JSON from --file or stdin")
    .option("-f, --file <path>", "Storyboard JSON file path or '-' for stdin")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const payload = await readJsonInput(rt, opts.file);
      let existingShots = 0;
      let epName = episodeId;
      try {
        const existing = await api.get<EpisodeInfo>(`/api/episodes/${episodeId}`);
        epName = existing.name;
        existingShots = existing.storyboard?.shots?.length ?? 0;
      } catch {
        // Ignore lookup error
      }
      if (existingShots > 0) {
        await requireConfirmation(rt, {
          action: "episode storyboard set",
          target: episodeId,
          summary: `Overwrite existing storyboard draft of "${epName}" (${existingShots} shots).`,
        });
      }
      const data = await api.put(`/api/episodes/${episodeId}/storyboard`, payload);
      emitResult(rt, data, () => `Updated storyboard for episode ${episodeId}`);
    });

  storyboard
    .command("generate <episodeId>")
    .description("Generate episode storyboard via DeepSeek")
    .option("--story <text>", "Story summary text")
    .option("--story-file <path>", "Read story text from file or '-' for stdin")
    .option("--duration <sec>", "Target total duration in seconds", "30")
    .option("--shot-count <n>", "Optional fixed shot count")
    .option("--mode-strategy <strategy>", "auto | i2v | ref2va", "auto")
    .option("--characters <ids>", "Comma-separated character IDs")
    .option("--style-hint <text>", "Optional style hint", "")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const story =
        opts.storyFile !== undefined
          ? (await readTextInput(rt, opts.storyFile)).trim()
          : (opts.story ?? "").trim();
      if (!story) {
        throw new Error("Provide --story <text> or --story-file <path|->");
      }

      try {
        const existing = await api.get<EpisodeInfo>(`/api/episodes/${episodeId}`);
        const count = existing.storyboard?.shots?.length ?? 0;
        if (count > 0) {
          await requireConfirmation(rt, {
            action: "episode storyboard generate",
            target: episodeId,
            summary: `Regenerating storyboard will overwrite ${count} existing draft shot(s) in "${existing.name}".`,
          });
        }
      } catch (err) {
        if (err instanceof Error && err.name === "CliError") throw err;
      }

      const body: Record<string, unknown> = {
        story,
        durationSec: parseOptionalNumber(opts.duration, "--duration") ?? 30,
        modeStrategy: opts.modeStrategy,
        characterIds: parseCsv(opts.characters) ?? [],
        styleHint: opts.styleHint ?? "",
      };
      const shotCount = parseOptionalInt(opts.shotCount, "--shot-count");
      if (shotCount !== undefined) body.shotCount = shotCount;

      const data = await api.post(
        `/api/episodes/${episodeId}/storyboard/generate`,
        body
      );
      emitResult(rt, data);
    });

  episode
    .command("sync-canvas <episodeId>")
    .description("Sync episode storyboard draft to canvas nodes, edges, and shots")
    .option(
      "--mode <mode>",
      "replace (keeps shots that already have a video) | append",
      "replace"
    )
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const mode = opts.mode === "append" ? "append" : "replace";
      if (mode === "replace") {
        let existing: EpisodeInfo | null = null;
        let doneShotIds = new Set<string>();
        try {
          existing = await api.get<EpisodeInfo>(`/api/episodes/${episodeId}`);
          const gens = await api.get<Array<{ shotId: string; status: string }>>(
            `/api/generations?episodeId=${encodeURIComponent(episodeId)}`
          );
          doneShotIds = new Set(
            gens.filter((g) => g.status === "done").map((g) => g.shotId)
          );
        } catch {
          // Ignore lookup error
        }
        const shotRows = existing?.shots ?? [];
        // Mirrors the server: shots with a generated or uploaded video are kept.
        const withVideo = findShotIdsWithManualVideo(
          existing?.canvas?.nodes ?? [],
          existing?.canvas?.edges ?? []
        );
        for (const id of doneShotIds) withVideo.add(id);
        const label = (sh: { id: string; name?: string }) => sh.name ?? sh.id;
        // Shots still referenced by the storyboard draft are kept (and refreshed).
        const inDraft = new Set(
          (existing?.storyboard?.shots ?? []).map((p) => p.syncedShotId)
        );
        const kept = shotRows.filter((sh) => withVideo.has(sh.id));
        const refreshed = shotRows.filter(
          (sh) => !withVideo.has(sh.id) && inDraft.has(sh.id)
        );
        const removed = shotRows.filter(
          (sh) => !withVideo.has(sh.id) && !inDraft.has(sh.id)
        );
        if (removed.length > 0) {
          const notes =
            (kept.length > 0
              ? ` Kept (already have a video): ${kept.map(label).join(", ")}.`
              : "") +
            (refreshed.length > 0
              ? ` Kept and refreshed from the draft: ${refreshed.map(label).join(", ")}.`
              : "");
          await requireConfirmation(rt, {
            action: "episode sync-canvas --mode replace",
            target: episodeId,
            summary: `Replace mode will delete ${removed.length} shot(s) that have no video and are not in the storyboard draft (${removed.map(label).join(", ")}) on "${existing?.name ?? episodeId}". Missing draft shots are re-inserted.${notes}`,
          });
        }
      }
      const data = await api.post(`/api/episodes/${episodeId}/storyboard/sync`, {
        mode,
      });
      emitResult(rt, data);
    });

  // --- subtitles ---
  const subtitles = episode
    .command("subtitles")
    .description("Subtitle operations for an episode");

  subtitles
    .command("generate <episodeId>")
    .description("Generate subtitles for all shots in an episode via DeepSeek")
    .action(async (episodeId: string) => {
      const { rt, api } = getCtx();
      const data = await api.post(`/api/episodes/${episodeId}/subtitles/generate`);
      emitResult(rt, data);
    });

  // --- stitch ---
  episode
    .command("stitch <episodeId>")
    .description("Stitch completed shot videos into a final episode mp4")
    .option("--transition <type>", "cut | fade", "cut")
    .option("--transition-sec <sec>", "Transition duration in seconds")
    .option("--burn-subtitles", "Burn subtitles into output video")
    .option("--mute", "Mute audio track")
    .option("-f, --file <path>", "Full stitch request JSON file or '-' for stdin")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = opts.file
        ? await readJsonInput<Record<string, unknown>>(rt, opts.file)
        : {};
      if (opts.transition && !opts.file) body.transition = opts.transition;
      const tSec = parseOptionalNumber(opts.transitionSec, "--transition-sec");
      if (tSec !== undefined) body.transitionSec = tSec;
      if (opts.burnSubtitles) body.burnSubtitles = true;
      if (opts.mute) body.mute = true;
      const data = await api.post(`/api/episodes/${episodeId}/stitch`, body);
      emitResult(rt, data);
    });

  // --- bundle export / import ---
  episode
    .command("export-bundle <episodeId>")
    .description(
      "Export an episode bundle (.zip) containing storyboard, canvas, shots, images, and referenced characters"
    )
    .option("-o, --out <path>", "Output .zip file path (defaults to <episodeId>.zip)")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const outPath = opts.out ?? `${episodeId}.zip`;
      const { bytes, contentType } = await api.requestBytes(
        `/api/episodes/${episodeId}/bundle`
      );
      await writeFile(outPath, bytes);
      emitResult(
        rt,
        { ok: true, episodeId, outPath, bytes: bytes.byteLength, contentType },
        () => `Exported episode bundle ${episodeId} (${bytes.byteLength} bytes) to ${outPath}`
      );
    });

  episode
    .command("import-bundle <projectId> <zipPath>")
    .description(
      "Import an episode bundle (.zip) as a new episode under a project (reuses matching local characters)"
    )
    .action(async (projectId: string, zipPath: string) => {
      const { rt, api } = getCtx();
      const file = Bun.file(zipPath);
      const form = new FormData();
      form.append("file", file, basename(zipPath));
      const data = await api.postForm<ImportEpisodeBundleResult>(
        `/api/projects/${projectId}/episodes/import-bundle`,
        form
      );
      emitResult(
        rt,
        data,
        () =>
          `Imported episode ${data.episode.id} (${data.summary.episodeName}): ${data.summary.shotsCreated} shots, ${data.summary.assetsImported} assets, ${data.summary.charactersCreated.length} new char(s), ${data.summary.charactersReused.length} reused char(s)`
      );
    });
}
