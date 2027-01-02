import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import { emitResult, formatTable, readJsonInput } from "../io";

interface ProjectSummary {
  id: string;
  name: string;
  archivedAt?: string | null;
  episodes?: Array<{ id: string; name: string }>;
}

export function registerProjectCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const project = program
    .command("project")
    .description("Manage projects (list, get, create, update, delete)");

  project
    .command("list")
    .description("List all projects and their episodes")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.get<ProjectSummary[]>("/api/projects");
      emitResult(rt, data, () => {
        if (data.length === 0) return "No projects.";
        return formatTable(
          ["ID", "NAME", "EPISODES", "STATUS"],
          data.map((p) => [
            p.id,
            p.name,
            String(p.episodes?.length ?? 0),
            p.archivedAt ? "archived" : "active",
          ])
        );
      });
    });

  project
    .command("get <id>")
    .description("Get project details")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<ProjectSummary>(
        `/api/projects/${encodeURIComponent(id)}`
      );
      emitResult(rt, data);
    });

  project
    .command("create")
    .description("Create a new project (auto-creates Episode 1)")
    .requiredOption("--name <name>", "Project name")
    .option("--description <text>", "Project story synopsis / world-building description")
    .option("--preset <general|live_action_vertical>", "Production preset (live_action_vertical sets 9:16 + live-action rules)")
    .option("--style-prefix <text>", "Style prefix prepended to shot prompts")
    .option("--style-suffix <text>", "Style suffix appended to shot prompts")
    .option("-f, --file <path>", "Video defaults JSON file or '-' for stdin")
    .option("--defaults <json-or-file>", "Alias of --file: video defaults JSON file or '-' for stdin")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { name: opts.name };
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.preset !== undefined) body.productionPreset = opts.preset;
      if (opts.stylePrefix !== undefined) body.stylePrefix = opts.stylePrefix;
      if (opts.styleSuffix !== undefined) body.styleSuffix = opts.styleSuffix;
      const defaultsFile = opts.file ?? opts.defaults;
      if (defaultsFile !== undefined) {
        body.defaults = await readJsonInput(rt, defaultsFile);
      }
      const data = await api.post<ProjectSummary>("/api/projects", body);
      emitResult(rt, data, () => `Created project ${data.id} (${data.name})`);
    });

  project
    .command("update <id>")
    .description("Update project metadata, style, defaults, or archive state")
    .option("--name <name>", "New project name")
    .option("--description <text>", "Project story synopsis / world-building description")
    .option(
      "--preset <general|live_action_vertical>",
      "Production preset: general | live_action_vertical"
    )
    .option("--style-prefix <text>", "Style prefix")
    .option("--style-suffix <text>", "Style suffix")
    .option("-f, --file <path>", "Video defaults JSON file or '-' for stdin")
    .option("--defaults <file>", "Alias of --file: video defaults JSON file or '-' for stdin")
    .option("--archive", "Archive this project")
    .option("--unarchive", "Restore archived project")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.name !== undefined) body.name = opts.name;
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.preset !== undefined) body.productionPreset = opts.preset;
      if (opts.stylePrefix !== undefined) body.stylePrefix = opts.stylePrefix;
      if (opts.styleSuffix !== undefined) body.styleSuffix = opts.styleSuffix;
      const defaultsFile = opts.file ?? opts.defaults;
      if (defaultsFile !== undefined) {
        body.defaults = await readJsonInput(rt, defaultsFile);
      }
      if (opts.archive) body.archived = true;
      if (opts.unarchive) body.archived = false;
      const data = await api.patch<ProjectSummary>(
        `/api/projects/${encodeURIComponent(id)}`,
        body
      );
      emitResult(rt, data, () => `Updated project ${data.id} (${data.name})`);
    });

  project
    .command("delete <id>")
    .description("Permanently delete a project and all its episodes/shots")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      let summary = `Permanently delete project ${id} and all its episodes, shots, and generations.`;
      try {
        const existing = await api.get<ProjectSummary>(
          `/api/projects/${encodeURIComponent(id)}`
        );
        summary = `Permanently delete project "${existing.name}" (${id}) with ${existing.episodes?.length ?? 0} episode(s).`;
      } catch {
        // Proceed with generic summary if lookup fails
      }
      await requireConfirmation(rt, {
        action: "project delete",
        target: id,
        summary,
      });
      const data = await api.delete<{ ok: boolean }>(
        `/api/projects/${encodeURIComponent(id)}`
      );
      emitResult(rt, data, () => `Deleted project ${id}`);
    });

  const cast = project
    .command("cast")
    .description("Manage characters linked to a project");

  cast
    .command("add <projectId> <characterId>")
    .description("Link an existing global character to a project")
    .option("--portrait <imageId>", "Optional default portrait image ID")
    .action(async (projectId: string, characterId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { characterId };
      if (opts.portrait !== undefined) body.portraitImageId = opts.portrait;
      const data = await api.post<ProjectSummary>(
        `/api/projects/${encodeURIComponent(projectId)}/cast`,
        body
      );
      emitResult(
        rt,
        data,
        () => `Linked character ${characterId} to project ${projectId}`
      );
    });

  cast
    .command("remove <projectId> <characterId>")
    .description("Unlink a character from a project (keeps character in global library)")
    .action(async (projectId: string, characterId: string) => {
      const { rt, api } = getCtx();
      const data = await api.delete<ProjectSummary>(
        `/api/projects/${encodeURIComponent(projectId)}/cast/${encodeURIComponent(characterId)}`
      );
      emitResult(
        rt,
        data,
        () => `Unlinked character ${characterId} from project ${projectId}`
      );
    });
}
