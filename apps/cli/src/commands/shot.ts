import { ShotKeyframePromptSchema } from "@storyloom/shared";
import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import {
  emitResult,
  formatTable,
  parseCsv,
  parseOptionalInt,
  readTextInput,
} from "../io";

async function readKeyframesFile(rt: CliRuntime, path: string) {
  const raw = await readTextInput(rt, path);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("--keyframes-file must contain valid JSON");
  }
  const parsed = ShotKeyframePromptSchema.array().safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `--keyframes-file must be a JSON array of {role, position?, prompt}: ${parsed.error.message}`
    );
  }
  return parsed.data;
}

interface ShotItem {
  id: string;
  episodeId: string;
  name: string;
  prompt: string;
  subtitle?: string;
  mode: string;
  seed: number;
  continueFromPrev?: boolean;
  length?: number | null;
  reviewStatus?: string;
  reviewNote?: string;
}

export function registerShotCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const shot = program
    .command("shot")
    .description(
      "Manage shots (list, create, update, review, accept-version, refine, extract-last-frame, delete)"
    );

  shot
    .command("list <episodeId>")
    .description("List all shots in an episode")
    .option(
      "--review-status <status>",
      "Filter by review status (unreviewed | ok | needs_rerun | pending)"
    )
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const raw = await api.get<ShotItem[]>(
        `/api/shots?episodeId=${encodeURIComponent(episodeId)}`
      );
      const data = opts.reviewStatus
        ? raw.filter((s) => (s.reviewStatus ?? "unreviewed") === opts.reviewStatus)
        : raw;
      emitResult(rt, data, () => {
        if (data.length === 0) return "No shots.";
        return formatTable(
          ["ID", "NAME", "MODE", "REVIEW", "NOTE", "PROMPT"],
          data.map((s) => [
            s.id,
            s.name,
            s.mode,
            s.reviewStatus ?? "unreviewed",
            (s.reviewNote ?? "").slice(0, 30),
            s.prompt.slice(0, 40) + (s.prompt.length > 40 ? "..." : ""),
          ])
        );
      });
    });

  shot
    .command("create <episodeId>")
    .description("Create a new shot in an episode")
    .option("--name <name>", "Shot name")
    .option("--sort-order <n>", "Sort order integer")
    .option("--image-prompt <text>", "Keyframe image prompt text")
    .option("--prompt <text>", "Video prompt text")
    .option("-f, --file <path>", "Read prompt from file or '-' for stdin")
    .option("--prompt-file <path>", "Alias of --file: read prompt from file or '-' for stdin")
    .option("--subtitle <text>", "Subtitle text")
    .option("--mode <mode>", "t2v | i2v | ref2va")
    .option("--mode-manual", "Lock mode from automatic inference")
    .option("--no-mode-manual", "Allow automatic mode inference")
    .option("--seed <n>", "Random seed integer")
    .option("--continue-from-prev", "Mark as a chained long-take continuing from the previous shot")
    .option("--no-continue-from-prev", "Do not chain from the previous shot")
    .option("--length <frames>", "Frame length integer")
    .option(
      "--review-status <status>",
      "Review status: unreviewed | ok | needs_rerun | pending"
    )
    .option("--review-note <text>", "Shot polish/review remark")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { episodeId };
      if (opts.name !== undefined) body.name = opts.name;
      const sortOrder = parseOptionalInt(opts.sortOrder, "--sort-order");
      if (sortOrder !== undefined) body.sortOrder = sortOrder;
      if (opts.imagePrompt !== undefined) body.imagePrompt = opts.imagePrompt;
      const promptFile = opts.file ?? opts.promptFile;
      if (promptFile !== undefined) {
        body.prompt = (await readTextInput(rt, promptFile)).trim();
      } else if (opts.prompt !== undefined) {
        body.prompt = opts.prompt;
      }
      if (opts.subtitle !== undefined) body.subtitle = opts.subtitle;
      if (opts.mode !== undefined) body.mode = opts.mode;
      if (opts.modeManual !== undefined) body.modeManual = Boolean(opts.modeManual);
      const seed = parseOptionalInt(opts.seed, "--seed");
      if (seed !== undefined) body.seed = seed;
      if (opts.continueFromPrev !== undefined) {
        body.continueFromPrev = Boolean(opts.continueFromPrev);
      }
      const length = parseOptionalInt(opts.length, "--length");
      if (length !== undefined) body.length = length;
      if (opts.reviewStatus !== undefined) body.reviewStatus = opts.reviewStatus;
      if (opts.reviewNote !== undefined) body.reviewNote = opts.reviewNote;

      const data = await api.post<ShotItem>("/api/shots", body);
      emitResult(rt, data, () => `Created shot ${data.id} (${data.name})`);
    });

  shot
    .command("update <id>")
    .description("Update an existing shot")
    .option("--name <name>", "Shot name")
    .option("--sort-order <n>", "Sort order integer")
    .option("--image-prompt <text>", "Keyframe image prompt text")
    .option(
      "--keyframes-file <path>",
      "Replace all keyframes from a JSON array of {role, position?, prompt} (file or '-' for stdin)"
    )
    .option("--prompt <text>", "Video prompt text")
    .option("-f, --file <path>", "Read prompt from file or '-' for stdin")
    .option("--prompt-file <path>", "Alias of --file: read prompt from file or '-' for stdin")
    .option("--subtitle <text>", "Subtitle text")
    .option("--mode <mode>", "t2v | i2v | ref2va")
    .option("--mode-manual", "Lock mode from automatic inference")
    .option("--no-mode-manual", "Allow automatic mode inference")
    .option("--seed <n>", "Random seed integer")
    .option("--continue-from-prev", "Chain seamlessly from previous shot")
    .option("--no-continue-from-prev", "Do not chain from previous shot")
    .option("--length <frames>", "Frame length integer (or 'null' to clear)")
    .option(
      "--review-status <status>",
      "Review status: unreviewed | ok | needs_rerun | pending"
    )
    .option("--review-note <text>", "Shot polish/review remark")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.name !== undefined) body.name = opts.name;
      const sortOrder = parseOptionalInt(opts.sortOrder, "--sort-order");
      if (sortOrder !== undefined) body.sortOrder = sortOrder;
      if (opts.imagePrompt !== undefined) body.imagePrompt = opts.imagePrompt;
      if (opts.keyframesFile !== undefined) {
        if (opts.keyframesFile === "-" && (opts.file ?? opts.promptFile) === "-") {
          throw new Error("--keyframes-file and --file cannot both read stdin");
        }
        body.keyframePrompts = await readKeyframesFile(rt, opts.keyframesFile);
      }
      const promptFile = opts.file ?? opts.promptFile;
      if (promptFile !== undefined) {
        body.prompt = (await readTextInput(rt, promptFile)).trim();
      } else if (opts.prompt !== undefined) {
        body.prompt = opts.prompt;
      }
      if (opts.subtitle !== undefined) body.subtitle = opts.subtitle;
      if (opts.mode !== undefined) body.mode = opts.mode;
      if (opts.modeManual !== undefined) {
        body.modeManual = Boolean(opts.modeManual);
      }
      const seed = parseOptionalInt(opts.seed, "--seed");
      if (seed !== undefined) body.seed = seed;
      if (opts.continueFromPrev !== undefined) {
        body.continueFromPrev = Boolean(opts.continueFromPrev);
      }
      if (opts.length === "null") {
        body.length = null;
      } else {
        const length = parseOptionalInt(opts.length, "--length");
        if (length !== undefined) body.length = length;
      }
      if (opts.reviewStatus !== undefined) body.reviewStatus = opts.reviewStatus;
      if (opts.reviewNote !== undefined) body.reviewNote = opts.reviewNote;

      const data = await api.patch<ShotItem>(`/api/shots/${encodeURIComponent(id)}`, body);
      emitResult(rt, data, () => `Updated shot ${data.id} (${data.name})`);
    });

  shot
    .command("reorder <episodeId> <shotIds...>")
    .description("Reorder shots in an episode by listing their IDs (space or comma separated)")
    .action(async (episodeId: string, shotIdsArgs: string[]) => {
      const { rt, api } = getCtx();
      const shotIds = shotIdsArgs.flatMap((item) => parseCsv(item) ?? []);
      const data = await api.put<ShotItem[]>("/api/shots/order", {
        episodeId,
        shotIds,
      });
      emitResult(rt, data, () => `Reordered ${data.length} shot(s)`);
    });

  shot
    .command("refine <id>")
    .description(
      "Refine a single shot's imagePrompt (Gemini), videoPrompt (MiniMax H3), subtitle (with timestamps), or all via AI"
    )
    .option(
      "--target <target>",
      "image | video | subtitle | all (also accepts imagePrompt | videoPrompt)",
      "all"
    )
    .option("--instruction <text>", "Optional user instruction for refinement", "")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const targetMap: Record<string, string> = {
        image: "imagePrompt",
        imagePrompt: "imagePrompt",
        video: "videoPrompt",
        videoPrompt: "videoPrompt",
        subtitle: "subtitle",
        all: "all",
      };
      const target = targetMap[String(opts.target ?? "all")];
      if (!target) {
        throw new Error(
          `Invalid --target "${opts.target}". Expected: image | video | subtitle | all`
        );
      }
      const data = await api.post<{
        shot: ShotItem;
        refined: {
          imagePrompt?: string;
          videoPrompt?: string;
          subtitle?: string;
        };
      }>(`/api/shots/${encodeURIComponent(id)}/refine`, {
        target,
        instruction: opts.instruction ?? "",
      });
      emitResult(rt, data, () => {
        const fields = Object.keys(data.refined).join(", ");
        return `Refined shot ${data.shot.id} (${data.shot.name}): updated ${fields}`;
      });
    });

  shot
    .command("extract-last-frame <id>")
    .description(
      "Extract the last video frame of a completed shot and attach it to the next shot or create a chained shot"
    )
    .option(
      "--action <action>",
      "attach_next | create_next | extract_only",
      "attach_next"
    )
    .option("--generation-id <genId>", "Specific done generation ID to extract from")
    .option("--target-shot <shotId>", "Target shot ID when --action=attach_next")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { action: opts.action };
      if (opts.generationId) body.generationId = opts.generationId;
      if (opts.targetShot) body.targetShotId = opts.targetShot;
      const data = await api.post<{
        asset: { id: string; url: string; filename: string };
        targetShot: ShotItem | null;
        createdShot: boolean;
      }>(`/api/shots/${encodeURIComponent(id)}/extract-last-frame`, body);
      emitResult(rt, data, () => {
        if (data.createdShot && data.targetShot) {
          return `Extracted last frame (${data.asset.id}) and created chained shot ${data.targetShot.id} (${data.targetShot.name})`;
        }
        if (data.targetShot) {
          return `Extracted last frame (${data.asset.id}) and attached as first frame of ${data.targetShot.id} (${data.targetShot.name})`;
        }
        return `Extracted last frame asset ${data.asset.id} (${data.asset.url})`;
      });
    });

  shot
    .command("accept-version <id>")
    .description(
      "Mark a shot as OK using a video generation version and optionally soft-discard older versions"
    )
    .option("--generation-id <genId>", "Generation ID to accept (defaults to latest active done)")
    .option("--keep-others", "Do not soft-discard other versions of this shot")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {
        discardOthers: !opts.keepOthers,
      };
      if (opts.generationId) body.generationId = opts.generationId;
      const data = await api.post<{
        shot: ShotItem;
        activeGenerationId: string;
        discardedCount: number;
      }>(`/api/shots/${encodeURIComponent(id)}/accept-version`, body);
      emitResult(
        rt,
        data,
        () =>
          `Accepted ${data.activeGenerationId} for shot ${id} (marked OK, soft-discarded ${data.discardedCount} older version(s))`
      );
    });

  shot
    .command("delete <id>")
    .description("Permanently delete a shot and its generation history")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      await requireConfirmation(rt, {
        action: "shot delete",
        target: id,
        summary: `Permanently delete shot ${id} and its associated generation records.`,
      });
      const data = await api.delete<{ ok: boolean }>(`/api/shots/${encodeURIComponent(id)}`);
      emitResult(rt, data, () => `Deleted shot ${id}`);
    });
}
