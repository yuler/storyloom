import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import {
  emitResult,
  formatTable,
  parseCsv,
  parseOptionalNumber,
} from "../io";

export function registerQueueCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  // --- queue ---
  const queue = program
    .command("queue")
    .description("Manage render queue and Colab balance");

  queue
    .command("status")
    .description("Get current queue, session, balance, and task snapshot")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.get("/api/queue");
      emitResult(rt, data);
    });

  queue
    .command("sync")
    .description("Sync Colab CU balance and active sessions")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.post("/api/queue/sync");
      emitResult(rt, data);
    });

  queue
    .command("balance")
    .description("Refresh Colab CU balance")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.post("/api/queue/balance");
      emitResult(rt, data);
    });

  queue
    .command("enqueue")
    .description("Enqueue shots or an entire episode for rendering")
    .option("--episode <episodeId>", "Enqueue shots in an episode")
    .option("--shots <ids>", "Comma-separated shot IDs")
    .option(
      "--filter <filter>",
      "Episode filter: all | needs_rerun | needs_rerun_and_pending | unrendered | not_ok"
    )
    .option("--scene <sceneId>", "Enqueue all eligible shots in a single scene")
    .option(
      "--status <statuses>",
      "Comma-separated review statuses to include (e.g. needs_rerun,pending)"
    )
    .option("--note <text>", "Optional note override snapshotted onto created generation(s)")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.episode) body.episodeId = opts.episode;
      if (opts.scene) body.sceneId = opts.scene;
      const shotIds = parseCsv(opts.shots);
      if (shotIds && shotIds.length > 0) body.shotIds = shotIds;
      if (opts.filter) body.filter = opts.filter;
      const statuses = parseCsv(opts.status);
      if (statuses && statuses.length > 0) body.statuses = statuses;
      if (opts.note !== undefined) body.note = opts.note;
      const data = await api.post("/api/queue/enqueue", body);
      emitResult(rt, data);
    });

  queue
    .command("start")
    .description("Start rendering queued tasks on the active session")
    .option("--budget <cu>", "Optional CU budget limit")
    .option("--gpu <gpu>", "Optional GPU spec")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      const budget = parseOptionalNumber(opts.budget, "--budget");
      if (budget !== undefined) body.budget = budget;
      if (opts.gpu) body.gpu = opts.gpu;
      const data = await api.post("/api/queue/start", body);
      emitResult(rt, data);
    });

  queue
    .command("stop")
    .description("Stop current rendering batch while keeping the GPU session alive")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.post("/api/queue/stop");
      emitResult(rt, data);
    });

  queue
    .command("remove-task <taskId>")
    .description(
      "Remove a queued or waiting task (not the shot currently rendering)"
    )
    .action(async (taskId: string) => {
      const { rt, api } = getCtx();
      await requireConfirmation(rt, {
        action: "queue remove-task",
        target: taskId,
        summary: `Remove task ${taskId} from the render queue.`,
      });
      const data = await api.delete(
        `/api/queue/tasks/${encodeURIComponent(taskId)}`
      );
      emitResult(rt, data, () => `Removed task ${taskId}`);
    });

  queue
    .command("clear-finished")
    .description("Hide finished (done/failed) tasks from the queue list")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.post<{ cleared: number }>(
        "/api/queue/tasks/clear-finished"
      );
      emitResult(rt, data, () => `Cleared ${data.cleared} finished task(s)`);
    });

  // --- session ---
  const session = program
    .command("session")
    .description("Manage persistent Colab GPU sessions");

  session
    .command("start")
    .description("Allocate and warm up a Colab GPU session")
    .option("--gpu <chain>", "GPU fallback chain, e.g. A100,L4 or L4")
    .option("--budget <cu>", "Session CU budget limit (or 'none' for unlimited)")
    .option("--idle-min <minutes>", "Auto-stop idle timeout in minutes (default 10)")
    .option("--auto-stop", "Force-enable auto-stop when the queue finishes (preference is persisted)")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.gpu) body.gpu = opts.gpu;
      if (opts.budget === "none") {
        body.budget = null;
      } else {
        const budget = parseOptionalNumber(opts.budget, "--budget");
        if (budget !== undefined) body.budget = budget;
      }
      const idleTimeoutMin = parseOptionalNumber(opts.idleMin, "--idle-min");
      if (idleTimeoutMin !== undefined) body.idleTimeoutMin = idleTimeoutMin;
      if (opts.autoStop) body.autoStopWhenDone = true;
      const data = await api.post("/api/queue/session", body);
      emitResult(rt, data);
    });

  session
    .command("extend")
    .description("Add minutes to the active session idle countdown (default +10m)")
    .option("--minutes <n>", "Minutes to add to the remaining idle countdown")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const minutes = parseOptionalNumber(opts.minutes, "--minutes");
      const data = await api.post(
        "/api/queue/session/extend",
        minutes !== undefined ? { minutes } : {}
      );
      emitResult(rt, data);
    });

  session
    .command("auto-stop <state>")
    .description("Persist auto-stop when all tasks finish (on|off)")
    .action(async (state: string) => {
      const { rt, api } = getCtx();
      const normalized = state.trim().toLowerCase();
      let enabled: boolean;
      if (normalized === "on" || normalized === "true" || normalized === "1") {
        enabled = true;
      } else if (normalized === "off" || normalized === "false" || normalized === "0") {
        enabled = false;
      } else {
        throw new Error(`Invalid state "${state}": expected "on" or "off"`);
      }
      const data = await api.post<{ ok: boolean; autoStopWhenDone: boolean }>(
        "/api/queue/session/auto-stop",
        { enabled }
      );
      emitResult(
        rt,
        data,
        () =>
          `Auto-stop when done: ${data.autoStopWhenDone ? "ON" : "OFF"}`
      );
    });

  session
    .command("stop")
    .description("Terminate the active Colab GPU session")
    .action(async () => {
      const { rt, api } = getCtx();
      await requireConfirmation(rt, {
        action: "session stop",
        target: "active-session",
        summary:
          "Terminate the active Colab GPU session. Any in-flight render will be aborted and requeued.",
      });
      const data = await api.post("/api/queue/session/stop");
      emitResult(rt, data, () => "Stopped active Colab session.");
    });

  session
    .command("stop-external <name>")
    .description("Terminate an external Colab session by name")
    .action(async (name: string) => {
      const { rt, api } = getCtx();
      await requireConfirmation(rt, {
        action: "session stop-external",
        target: name,
        summary: `Terminate external Colab session "${name}". Unsaved work on that runtime will be lost.`,
      });
      const data = await api.post(
        `/api/queue/sessions/${encodeURIComponent(name)}/stop`
      );
      emitResult(rt, data, () => `Stopped external session ${name}.`);
    });

  // --- generation ---
  const generation = program
    .command("generation")
    .description("Inspect and manage video generation versions (list, update, purge-discarded)");

  generation
    .command("list <episodeId>")
    .description("List all generations for shots in an episode")
    .action(async (episodeId: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<
        Array<{
          id: string;
          shotId: string;
          status: string;
          mode: string;
          note?: string;
          discardedAt?: string | null;
          assetUrl: string | null;
        }>
      >(`/api/generations?episodeId=${encodeURIComponent(episodeId)}`);
      emitResult(rt, data, () => {
        if (data.length === 0) return "No generations.";
        return formatTable(
          ["ID", "SHOT", "MODE", "STATUS", "DISCARDED", "NOTE", "ASSET"],
          data.map((g) => [
            g.id,
            g.shotId,
            g.mode,
            g.status,
            g.discardedAt ? "yes" : "-",
            (g.note ?? "").slice(0, 30),
            g.assetUrl ?? "-",
          ])
        );
      });
    });

  generation
    .command("update <id>")
    .description("Update a generation version's note or soft-discard/restore it")
    .option("--note <text>", "Version note text")
    .option("--discard", "Soft-discard this video version")
    .option("--restore", "Restore a soft-discarded video version")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      if (opts.discard && opts.restore) {
        throw new Error("Cannot pass both --discard and --restore");
      }
      const body: Record<string, unknown> = {};
      if (opts.note !== undefined) body.note = opts.note;
      if (opts.discard) body.discarded = true;
      if (opts.restore) body.discarded = false;
      const data = await api.patch(
        `/api/generations/${encodeURIComponent(id)}`,
        body
      );
      emitResult(rt, data, () => `Updated generation ${id}`);
    });

  generation
    .command("purge-discarded")
    .description("Permanently delete soft-discarded video versions and their orphan mp4 files")
    .option("--episode <episodeId>", "Limit purge to a single episode")
    .option("--shot <shotId>", "Limit purge to a single shot")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const scopeDesc = opts.shot
        ? `shot ${opts.shot}`
        : opts.episode
          ? `episode ${opts.episode}`
          : "all episodes";
      await requireConfirmation(rt, {
        action: "generation purge-discarded",
        target: opts.shot ?? opts.episode ?? "all",
        summary: `Permanently delete soft-discarded video versions and unreferenced mp4 files in ${scopeDesc}.`,
      });
      const body: Record<string, unknown> = {};
      if (opts.episode) body.episodeId = opts.episode;
      if (opts.shot) body.shotId = opts.shot;
      const data = await api.post<{
        ok: boolean;
        deletedCount: number;
        freedBytes: number;
      }>("/api/generations/purge-discarded", body);
      emitResult(
        rt,
        data,
        () =>
          `Purged ${data.deletedCount} discarded generation(s), freed ${data.freedBytes} bytes.`
      );
    });
}
