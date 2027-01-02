import { basename } from "node:path";
import type {
  CanvasEdge,
  CanvasNode,
  ImportEpisodeBundleResult,
} from "@storyloom/shared";
import type { Command } from "commander";
import { CliError, DryRunAbort, type ApiClient, type CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import {
  assertLocalFileReadable,
  emitResult,
  formatTable,
  parseCsv,
  parseOptionalInt,
  parseOptionalNumber,
  readJsonInput,
  readTextInput,
  safeWriteDownloadedFile,
} from "../io";

interface EpisodeInfo {
  id: string;
  projectId: string;
  name: string;
  archivedAt?: string | null;
  scenes?: Array<{ id: string; title?: string }>;
  shots?: Array<{ id: string; name?: string; subtitle?: string }>;
  canvas?: { nodes?: CanvasNode[]; edges?: CanvasEdge[] };
  storyboard?: {
    story?: string;
    styleHint?: string;
    characterIds?: string[];
    shots?: Array<{ syncedShotId?: string | null }>;
  } | null;
}

export function registerEpisodeCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const episode = program
    .command("episode")
    .description("Manage episodes, storyboards, canvas, subtitles, and stitching");

  episode
    .command("list <projectId>")
    .description("List all episodes in a project")
    .action(async (projectId: string) => {
      const { rt, api } = getCtx();
      const project = await api.get<{
        id: string;
        name: string;
        episodes?: EpisodeInfo[];
      }>(`/api/projects/${encodeURIComponent(projectId)}`);
      const data = project.episodes ?? [];
      emitResult(rt, data, () => {
        if (data.length === 0) return "No episodes.";
        return formatTable(
          ["ID", "NAME", "STATUS"],
          data.map((ep) => [ep.id, ep.name, ep.archivedAt ? "archived" : "active"])
        );
      });
    });

  episode
    .command("get <id>")
    .description("Get episode details including shots, canvas, and storyboard")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<EpisodeInfo>(
        `/api/episodes/${encodeURIComponent(id)}`
      );
      emitResult(rt, data);
    });

  episode
    .command("create <projectId>")
    .description("Create a new episode under a project")
    .requiredOption("--name <name>", "Episode name")
    .option("-f, --file <path>", "Video defaults JSON file or '-' for stdin")
    .option("--defaults <file>", "Alias of --file: video defaults JSON file or '-' for stdin")
    .action(async (projectId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { name: opts.name };
      const defaultsFile = opts.file ?? opts.defaults;
      if (defaultsFile !== undefined) {
        body.defaults = await readJsonInput(rt, defaultsFile);
      }
      const data = await api.post<EpisodeInfo>(
        `/api/projects/${encodeURIComponent(projectId)}/episodes`,
        body
      );
      emitResult(rt, data, () => `Created episode ${data.id} (${data.name})`);
    });

  episode
    .command("update <id>")
    .description("Update episode name, sort order, default parameters, or archive state")
    .option("--name <name>", "Episode name")
    .option("--sort-order <n>", "Sort order integer")
    .option("-f, --file <path>", "Video defaults JSON file or '-' for stdin")
    .option("--defaults <file>", "Alias of --file: video defaults JSON file or '-' for stdin")
    .option("--archive", "Archive this episode")
    .option("--unarchive", "Restore archived episode")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.name !== undefined) body.name = opts.name;
      const sortOrder = parseOptionalInt(opts.sortOrder, "--sort-order");
      if (sortOrder !== undefined) body.sortOrder = sortOrder;
      const defaultsFile = opts.file ?? opts.defaults;
      if (defaultsFile !== undefined) {
        body.defaults = await readJsonInput(rt, defaultsFile);
      }
      if (opts.archive) body.archived = true;
      if (opts.unarchive) body.archived = false;
      const data = await api.patch<EpisodeInfo>(
        `/api/episodes/${encodeURIComponent(id)}`,
        body
      );
      emitResult(rt, data, () => `Updated episode ${data.id} (${data.name})`);
    });

  episode
    .command("delete <id>")
    .description("Permanently delete an episode and its shots")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      let summary = `Permanently delete episode ${id} and all its shots.`;
      try {
        const existing = await api.get<EpisodeInfo>(
          `/api/episodes/${encodeURIComponent(id)}`
        );
        summary = `Permanently delete episode "${existing.name}" (${id}) with ${existing.shots?.length ?? 0} shot(s).`;
      } catch {
        // Use generic summary
      }
      await requireConfirmation(rt, {
        action: "episode delete",
        target: id,
        summary,
      });
      const data = await api.delete<{ ok: boolean }>(
        `/api/episodes/${encodeURIComponent(id)}`
      );
      emitResult(rt, data, () => `Deleted episode ${id}`);
    });

  // --- canvas ---
  const canvas = episode.command("canvas").description("Read or overwrite episode canvas");

  canvas
    .command("get <episodeId>")
    .description("Get episode canvas JSON (nodes, edges, viewport)")
    .action(async (episodeId: string) => {
      const { rt, api } = getCtx();
      const ep = await api.get<EpisodeInfo>(
        `/api/episodes/${encodeURIComponent(episodeId)}`
      );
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
        const existing = await api.get<EpisodeInfo>(
          `/api/episodes/${encodeURIComponent(episodeId)}`
        );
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
      const data = await api.put(
        `/api/episodes/${encodeURIComponent(episodeId)}/canvas`,
        payload
      );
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
      const ep = await api.get<EpisodeInfo>(
        `/api/episodes/${encodeURIComponent(episodeId)}`
      );
      emitResult(rt, ep.storyboard ?? null);
    });

  storyboard
    .command("set <episodeId>")
    .description("Overwrite episode storyboard JSON from --file or stdin")
    .option("-f, --file <path>", "Storyboard JSON file path or '-' for stdin")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const payload = await readJsonInput(rt, opts.file);
      const existing = await api.get<EpisodeInfo>(
        `/api/episodes/${encodeURIComponent(episodeId)}`
      );
      const sb = existing.storyboard;
      const hasExistingStoryboard = Boolean(
        sb &&
          (sb.story?.trim() ||
            sb.styleHint?.trim() ||
            (sb.characterIds?.length ?? 0) > 0 ||
            (sb.shots?.length ?? 0) > 0)
      );
      if (hasExistingStoryboard || rt.dryRun) {
        await requireConfirmation(rt, {
          action: "episode storyboard set",
          target: episodeId,
          summary: hasExistingStoryboard
            ? `Overwrite existing storyboard metadata of "${existing.name}".`
            : `Set storyboard metadata for "${existing.name}".`,
        });
      }
      const data = await api.put(
        `/api/episodes/${encodeURIComponent(episodeId)}/storyboard`,
        payload
      );
      emitResult(rt, data, () => `Updated storyboard for episode ${episodeId}`);
    });

  storyboard
    .command("generate <episodeId>")
    .description(
      "Generate episode storyboard via AI text model and immediately update shots and canvas (preserving shots that already have a video)"
    )
    .option("--story <text>", "Story summary text")
    .option("-f, --file <path>", "Read story text from file or '-' for stdin")
    .option("--story-file <path>", "Alias of --file: read story text from file or '-' for stdin")
    .option("--duration <sec>", "Optional target total duration in seconds")
    .option("--shot-count <n>", "Optional fixed shot count")
    .option("--mode-strategy <strategy>", "auto | i2v | ref2va", "i2v")
    .option("--characters <ids>", "Comma-separated character IDs")
    .option("--style-hint <text>", "Optional style hint", "")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const storyFile = opts.file ?? opts.storyFile;
      const story =
        storyFile !== undefined
          ? (await readTextInput(rt, storyFile)).trim()
          : (opts.story ?? "").trim();
      if (!story) {
        throw new Error("Provide --story <text> or -f/--file <path|->");
      }

      try {
        const existing = await api.get<EpisodeInfo>(
          `/api/episodes/${encodeURIComponent(episodeId)}`
        );
        const count = existing.shots?.length ?? 0;
        if (count > 0) {
          await requireConfirmation(rt, {
            action: "episode storyboard generate",
            target: episodeId,
            summary: `Regenerating storyboard will replace existing shots without a video in "${existing.name}" (currently ${count} shot(s)) and update its canvas.`,
          });
        }
      } catch (err) {
        if (
          err instanceof DryRunAbort ||
          (err instanceof Error && err.name === "CliError")
        ) {
          throw err;
        }
      }

      const body: Record<string, unknown> = {
        story,
        modeStrategy: opts.modeStrategy,
        characterIds: parseCsv(opts.characters) ?? [],
        styleHint: opts.styleHint ?? "",
      };
      const durationSec = parseOptionalNumber(opts.duration, "--duration");
      if (durationSec !== undefined) body.durationSec = durationSec;
      const shotCount = parseOptionalInt(opts.shotCount, "--shot-count");
      if (shotCount !== undefined) body.shotCount = shotCount;

      const data = await api.post(
        `/api/episodes/${encodeURIComponent(episodeId)}/storyboard/generate`,
        body
      );
      emitResult(rt, data);
    });

  storyboard
    .command("extract-assets <episodeId>")
    .description(
      "Extract core scenes, props, and elements from episode story/shots into project asset library via AI"
    )
    .option("--story <text>", "Optional story text override")
    .option("--style-hint <text>", "Optional style hint")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.story !== undefined) body.story = opts.story;
      if (opts.styleHint !== undefined) body.styleHint = opts.styleHint;
      const data = await api.post(
        `/api/episodes/${encodeURIComponent(episodeId)}/storyboard/extract-assets`,
        body
      );
      emitResult(rt, data);
    });

  // --- subtitles ---
  const subtitles = episode
    .command("subtitles")
    .description("Subtitle operations for an episode");

  subtitles
    .command("generate <episodeId>")
    .description("Generate subtitles for all shots in an episode via AI text model")
    .action(async (episodeId: string) => {
      const { rt, api } = getCtx();
      const existing = await api.get<EpisodeInfo>(
        `/api/episodes/${encodeURIComponent(episodeId)}`
      );
      const existingSubCount = (existing.shots ?? []).filter((s) =>
        Boolean(s.subtitle?.trim())
      ).length;
      if (existingSubCount > 0 || rt.dryRun) {
        await requireConfirmation(rt, {
          action: "episode subtitles generate",
          target: episodeId,
          summary:
            existingSubCount > 0
              ? `Overwrite subtitles on ${existingSubCount} shot(s) of "${existing.name}".`
              : `Generate subtitles for "${existing.name}" via AI text model.`,
        });
      }
      const data = await api.post(
        `/api/episodes/${encodeURIComponent(episodeId)}/subtitles/generate`
      );
      emitResult(rt, data);
    });

  // --- stitch ---
  episode
    .command("stitch <episodeId>")
    .description("Stitch completed shot videos into a final episode mp4")
    .option("--transition <type>", "none | fade | fadeblack (also accepts cut)", "none")
    .option("--transition-sec <sec>", "Transition duration in seconds")
    .option("--burn-subtitles", "Burn subtitles into output video")
    .option("--no-burn-subtitles", "Disable burning subtitles into output video")
    .option(
      "--subtitle-preset <preset>",
      "Subtitle style preset: classic | warm_yellow | dark_box | soft_shadow"
    )
    .option(
      "--subtitle-scale <scale>",
      "Subtitle font size multiplier (0.65 - 1.5, default 1.0)"
    )
    .option(
      "--subtitle-margin <pct>",
      "Subtitle bottom margin percentage of frame height (2 - 25, default 8)"
    )
    .option("--mute", "Mute audio track")
    .option("-f, --file <path>", "Full stitch request JSON file or '-' for stdin")
    .action(async (episodeId: string, opts, cmd: Command) => {
      const { rt, api } = getCtx();
      let body: Record<string, unknown> = {};
      if (opts.file) {
        const parsed = await readJsonInput<unknown>(rt, opts.file);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new CliError("Stitch --file must contain a JSON object", 1);
        }
        body = { ...(parsed as Record<string, unknown>) };
      }
      const transitionFromCli =
        cmd.getOptionValueSource?.("transition") === "cli";
      if (opts.transition && (transitionFromCli || !opts.file)) {
        body.transition = opts.transition === "cut" ? "none" : opts.transition;
      }
      const tSec = parseOptionalNumber(opts.transitionSec, "--transition-sec");
      if (tSec !== undefined) body.transitionSec = tSec;
      if (opts.burnSubtitles === true) body.burnSubtitles = true;
      if (opts.burnSubtitles === false) body.burnSubtitles = false;
      if (opts.mute) body.muteAudio = true;

      const scale = parseOptionalNumber(opts.subtitleScale, "--subtitle-scale");
      const margin = parseOptionalNumber(opts.subtitleMargin, "--subtitle-margin");
      if (
        opts.subtitlePreset !== undefined ||
        scale !== undefined ||
        margin !== undefined
      ) {
        const existingStyle =
          body.subtitleStyle && typeof body.subtitleStyle === "object"
            ? (body.subtitleStyle as Record<string, unknown>)
            : {};
        body.subtitleStyle = {
          ...existingStyle,
          ...(opts.subtitlePreset !== undefined
            ? { preset: opts.subtitlePreset }
            : {}),
          ...(scale !== undefined ? { fontScale: scale } : {}),
          ...(margin !== undefined ? { marginBottomPct: margin } : {}),
        };
      }

      const data = await api.post(
        `/api/episodes/${encodeURIComponent(episodeId)}/stitch`,
        body
      );
      emitResult(rt, data);
    });

  // --- bundle export / import ---
  episode
    .command("plan-scenes <episodeId>")
    .description("Split a long script or outline into structured scenes (Stage 1)")
    .option("--story <text>", "Full episode script or outline")
    .option("-f, --file <path>", "Read script/outline from file or '-' for stdin")
    .option("--duration <sec>", "Target total duration in seconds (e.g. 600)")
    .option("--scenes <n>", "Target number of scenes (e.g. 6)")
    .option("--characters <ids>", "Comma-separated character IDs")
    .option("--append", "Append scenes instead of replacing empty scenes", false)
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const story =
        opts.file !== undefined
          ? await readTextInput(rt, opts.file)
          : opts.story;
      if (!story || !story.trim()) {
        throw new Error("Provide --story or --file");
      }
      const body: Record<string, unknown> = {
        story: story.trim(),
        replace: !opts.append,
      };
      if (opts.duration !== undefined) {
        body.totalDurationSec = parseOptionalInt(opts.duration, "--duration");
      }
      if (opts.scenes !== undefined) {
        body.sceneCount = parseOptionalInt(opts.scenes, "--scenes");
      }
      if (opts.characters !== undefined) {
        body.characterIds = parseCsv(opts.characters);
      }
      if (!opts.append || rt.dryRun) {
        const existing = await api.get<EpisodeInfo>(
          `/api/episodes/${encodeURIComponent(episodeId)}`
        );
        const sceneCount = existing.scenes?.length ?? 0;
        if ((!opts.append && sceneCount > 0) || rt.dryRun) {
          await requireConfirmation(rt, {
            action: "episode plan-scenes",
            target: episodeId,
            summary: !opts.append && sceneCount > 0
              ? `Re-plan scenes for "${existing.name}" (replaces empty scenes among ${sceneCount} existing scene(s)).`
              : `Plan scenes for "${existing.name}" via AI text model.`,
          });
        }
      }
      const data = await api.post<{
        scenes: Array<{ id: string; title: string; targetDurationSec?: number | null }>;
        newProjectAssets?: Array<{ id: string; name: string }>;
      }>(`/api/episodes/${encodeURIComponent(episodeId)}/plan-scenes`, body);
      emitResult(
        rt,
        data,
        () =>
          `Planned ${data.scenes.length} scene(s): ${data.scenes.map((s) => s.title).join(", ")}`
      );
    });

  episode
    .command("export-bundle <episodeId>")
    .description(
      "Export an episode bundle (.zip) containing storyboard, canvas, shots, images, and referenced characters"
    )
    .option("-o, --out <path>", "Output .zip file path (defaults to <episodeId>.zip)")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const safeDefault = `${basename(episodeId).replace(/[^a-zA-Z0-9._-]/g, "_") || "episode"}.zip`;
      const outPath = opts.out ?? safeDefault;
      const { bytes, contentType } = await api.requestBytes(
        `/api/episodes/${encodeURIComponent(episodeId)}/bundle`
      );
      await safeWriteDownloadedFile(
        rt,
        outPath,
        bytes,
        "episode export-bundle",
        episodeId
      );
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
      await assertLocalFileReadable(zipPath);
      const file = Bun.file(zipPath);
      const form = new FormData();
      form.append("file", file, basename(zipPath));
      const data = await api.postForm<ImportEpisodeBundleResult>(
        `/api/projects/${encodeURIComponent(projectId)}/episodes/import-bundle`,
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
