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

interface SceneInfo {
  id: string;
  episodeId: string;
  sortOrder: number;
  title: string;
  location?: string;
  summary?: string;
  targetDurationSec?: number | null;
  transitionOut?: string;
  shots?: Array<{ id: string; name?: string }>;
}

export function registerSceneCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const scene = program
    .command("scene")
    .description("Manage episode scenes (multi-scene long episodes) and per-scene storyboards");

  scene
    .command("list <episodeId>")
    .description("List scenes in an episode")
    .action(async (episodeId: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<SceneInfo[]>(
        `/api/scenes?episodeId=${encodeURIComponent(episodeId)}`
      );
      emitResult(rt, data, () => {
        if (data.length === 0) return "No scenes.";
        return formatTable(
          ["ID", "ORDER", "TITLE", "LOCATION", "DUR"],
          data.map((s) => [
            s.id,
            String(s.sortOrder),
            s.title,
            s.location || "-",
            s.targetDurationSec ? `${s.targetDurationSec}s` : "-",
          ])
        );
      });
    });

  scene
    .command("get <id>")
    .description("Get scene details including its shots")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<SceneInfo>(
        `/api/scenes/${encodeURIComponent(id)}`
      );
      emitResult(rt, data);
    });

  scene
    .command("create <episodeId>")
    .description("Create a new scene under an episode")
    .option("--title <title>", "Scene title")
    .option("--location <location>", "Scene location and time of day")
    .option("--summary <text>", "Scene summary / beat sheet")
    .option("--summary-file <path>", "Read summary from file or '-' for stdin")
    .option("--duration <sec>", "Target duration in seconds")
    .option("--characters <ids>", "Comma-separated character IDs")
    .option("--transition <none|fade_black>", "Outgoing transition")
    .action(async (episodeId: string, opts) => {
      const { rt, api } = getCtx();
      const summary =
        opts.summaryFile !== undefined
          ? await readTextInput(rt, opts.summaryFile)
          : opts.summary;
      const body: Record<string, unknown> = { episodeId };
      if (opts.title !== undefined) body.title = opts.title;
      if (opts.location !== undefined) body.location = opts.location;
      if (summary !== undefined) body.summary = summary;
      if (opts.duration !== undefined) {
        body.targetDurationSec = parseOptionalInt(opts.duration, "--duration");
      }
      if (opts.characters !== undefined) {
        body.characterIds = parseCsv(opts.characters);
      }
      if (opts.transition !== undefined) {
        body.transitionOut = opts.transition;
      }
      const data = await api.post<SceneInfo>("/api/scenes", body);
      emitResult(rt, data, () => `Created scene ${data.id} (${data.title})`);
    });

  scene
    .command("update <id>")
    .description("Update scene metadata")
    .option("--title <title>", "Scene title")
    .option("--location <location>", "Scene location")
    .option("--summary <text>", "Scene summary")
    .option("--summary-file <path>", "Read summary from file or '-' for stdin")
    .option("--duration <sec>", "Target duration in seconds")
    .option("--transition <none|fade_black>", "Outgoing transition")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const summary =
        opts.summaryFile !== undefined
          ? await readTextInput(rt, opts.summaryFile)
          : opts.summary;
      const body: Record<string, unknown> = {};
      if (opts.title !== undefined) body.title = opts.title;
      if (opts.location !== undefined) body.location = opts.location;
      if (summary !== undefined) body.summary = summary;
      if (opts.duration !== undefined) {
        body.targetDurationSec = parseOptionalInt(opts.duration, "--duration");
      }
      if (opts.transition !== undefined) body.transitionOut = opts.transition;
      const data = await api.patch<SceneInfo>(
        `/api/scenes/${encodeURIComponent(id)}`,
        body
      );
      emitResult(rt, data, () => `Updated scene ${data.id} (${data.title})`);
    });

  scene
    .command("reorder <episodeId> <sceneIds...>")
    .description("Reorder scenes inside an episode")
    .action(async (episodeId: string, sceneIds: string[]) => {
      const { rt, api } = getCtx();
      const data = await api.put<SceneInfo[]>("/api/scenes/order", {
        episodeId,
        sceneIds,
      });
      emitResult(rt, data, () => `Reordered ${data.length} scenes.`);
    });

  scene
    .command("delete <id>")
    .description("Delete a scene and its shots (requires confirmation)")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const existing = await api.get<SceneInfo>(
        `/api/scenes/${encodeURIComponent(id)}`
      );
      await requireConfirmation(rt, {
        action: `Delete scene ${existing.id} (${existing.title})`,
        target: existing.id,
        summary: [
          `Scene: ${existing.title} (${existing.id})`,
          `Shots to delete: ${existing.shots?.length ?? 0}`,
        ].join("\n"),
      });
      const data = await api.delete<{ ok: boolean; id: string }>(
        `/api/scenes/${encodeURIComponent(id)}`
      );
      emitResult(rt, data, () => `Deleted scene ${existing.id} (${existing.title})`);
    });

  scene
    .command("generate-storyboard <sceneId>")
    .description("Generate AI storyboard shots for a single scene (Stage 2)")
    .option("--story <text>", "Override scene summary for this generation")
    .option("--story-file <path>", "Read story from file or '-' for stdin")
    .option("--duration <sec>", "Target duration in seconds")
    .option("--shots <n>", "Target shot count")
    .option("--mode <auto|i2v|ref2va>", "Mode strategy", "i2v")
    .option(
      "--keyframes <rich|balanced|first_only>",
      "Keyframe strategy (defaults to rich for live_action_vertical, balanced otherwise)"
    )
    .option("--long-take <auto|none|more>", "Long take strategy", "auto")
    .option("--style-hint <text>", "Extra style hint")
    .action(async (sceneId: string, opts) => {
      const { rt, api } = getCtx();
      const existing = await api.get<SceneInfo>(
        `/api/scenes/${encodeURIComponent(sceneId)}`
      );
      if ((existing.shots?.length ?? 0) > 0) {
        await requireConfirmation(rt, {
          action: `Regenerate storyboard for scene ${existing.id} (${existing.title})`,
          target: existing.id,
          summary: [
            `Scene: ${existing.title} (${existing.id})`,
            `Existing shots without videos will be replaced (${existing.shots?.length ?? 0} total shots).`,
          ].join("\n"),
        });
      }
      const story =
        opts.storyFile !== undefined
          ? await readTextInput(rt, opts.storyFile)
          : opts.story;
      const body: Record<string, unknown> = {
        modeStrategy: opts.mode,
        longTakeStrategy: opts.longTake,
      };
      if (opts.keyframes !== undefined) body.keyframeStrategy = opts.keyframes;
      if (story !== undefined) body.story = story;
      if (opts.duration !== undefined) {
        body.durationSec = parseOptionalInt(opts.duration, "--duration");
      }
      if (opts.shots !== undefined) {
        body.shotCount = parseOptionalInt(opts.shots, "--shots");
      }
      if (opts.styleHint !== undefined) body.styleHint = opts.styleHint;
      const data = await api.post<{
        scene: SceneInfo;
        shots: Array<{ id: string; name: string }>;
      }>(`/api/scenes/${encodeURIComponent(sceneId)}/storyboard/generate`, body);
      emitResult(
        rt,
        data,
        () => `Generated ${data.shots.length} shots for scene ${data.scene.title}`
      );
    });
}
