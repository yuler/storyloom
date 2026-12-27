import { basename } from "node:path";
import type { ProjectAsset } from "@storyloom/shared";
import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import { emitResult, formatTable } from "../io";

export function registerProjectAssetCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const cmd = program
    .command("project-asset")
    .description(
      "Manage project-level visual assets (scenes, props, elements) and reference images"
    );

  cmd
    .command("list <projectId>")
    .description("List visual assets for a project")
    .option("--episode <episodeId>", "Filter to assets used by an episode")
    .option("--missing-first", "Sort assets without images first", false)
    .action(async (projectId: string, opts) => {
      const { rt, api } = getCtx();
      const qs = new URLSearchParams();
      if (opts.episode) qs.set("episodeId", opts.episode);
      if (opts.missingFirst) qs.set("missingFirst", "true");
      const query = qs.toString();
      const data = await api.get<ProjectAsset[]>(
        `/api/projects/${encodeURIComponent(projectId)}/assets${query ? `?${query}` : ""}`
      );
      emitResult(rt, data, () => {
        if (data.length === 0) return "No project assets.";
        return formatTable(
          ["ID", "KIND", "NAME", "IMAGES"],
          data.map((a) => [a.id, a.kind, a.name, String(a.images.length)])
        );
      });
    });

  cmd
    .command("get <id>")
    .description("Get project asset details")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<ProjectAsset>(
        `/api/project-assets/${encodeURIComponent(id)}`
      );
      emitResult(rt, data);
    });

  cmd
    .command("create <projectId>")
    .description("Create a project visual asset (scene / prop / element)")
    .requiredOption("--name <name>", "Asset name")
    .option("--kind <kind>", "scene | prop | element", "scene")
    .option("--description <text>", "Visual description", "")
    .option("--image-prompt <text>", "Gemini reference image prompt", "")
    .action(async (projectId: string, opts) => {
      const { rt, api } = getCtx();
      const data = await api.post<ProjectAsset>(
        `/api/projects/${encodeURIComponent(projectId)}/assets`,
        {
          kind: opts.kind,
          name: opts.name,
          description: opts.description ?? "",
          imagePrompt: opts.imagePrompt ?? "",
        }
      );
      emitResult(rt, data, () => `Created project asset ${data.id} (${data.name})`);
    });

  cmd
    .command("update <id>")
    .description("Update a project visual asset")
    .option("--kind <kind>", "scene | prop | element")
    .option("--name <name>", "New name")
    .option("--description <text>", "Visual description")
    .option("--image-prompt <text>", "Gemini reference image prompt")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.kind !== undefined) body.kind = opts.kind;
      if (opts.name !== undefined) body.name = opts.name;
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.imagePrompt !== undefined) body.imagePrompt = opts.imagePrompt;
      const data = await api.patch<ProjectAsset>(
        `/api/project-assets/${encodeURIComponent(id)}`,
        body
      );
      emitResult(rt, data, () => `Updated project asset ${data.id} (${data.name})`);
    });

  cmd
    .command("delete <id>")
    .description("Permanently delete a project asset and its reference images")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      let summary = `Permanently delete project asset ${id} and all its images.`;
      try {
        const existing = await api.get<ProjectAsset>(
          `/api/project-assets/${encodeURIComponent(id)}`
        );
        summary = `Permanently delete project asset "${existing.name}" (${id}, ${existing.kind}) with ${existing.images.length} image(s).`;
      } catch {
        // Fallback to generic summary
      }
      await requireConfirmation(rt, {
        action: "project-asset delete",
        target: id,
        summary,
      });
      const data = await api.delete<{ ok: boolean }>(
        `/api/project-assets/${encodeURIComponent(id)}`
      );
      emitResult(rt, data, () => `Deleted project asset ${id}`);
    });

  const image = cmd
    .command("image")
    .description("Manage reference images for a project asset");

  image
    .command("upload <projectAssetId> <file>")
    .description("Upload a reference image for a project asset")
    .option("--label <label>", "Image label")
    .option("--no-default", "Do not set this image as default")
    .action(async (projectAssetId: string, filePath: string, opts) => {
      const { rt, api } = getCtx();
      const file = Bun.file(filePath);
      const form = new FormData();
      form.append("file", file, basename(filePath));
      if (opts.label) form.append("label", opts.label);
      if (opts.default === false) form.append("setDefault", "false");
      const data = await api.postForm(
        `/api/project-assets/${encodeURIComponent(projectAssetId)}/images`,
        form
      );
      emitResult(rt, data, () => `Uploaded image to project asset ${projectAssetId}`);
    });

  image
    .command("set-default <projectAssetId> <imageId>")
    .description("Set a project asset image as default")
    .action(async (projectAssetId: string, imageId: string) => {
      const { rt, api } = getCtx();
      const data = await api.patch(
        `/api/project-assets/${encodeURIComponent(projectAssetId)}/images/${encodeURIComponent(imageId)}`,
        { isDefault: true }
      );
      emitResult(rt, data, () => `Set image ${imageId} as default`);
    });

  image
    .command("delete <projectAssetId> <imageId>")
    .description("Delete a reference image from a project asset")
    .action(async (projectAssetId: string, imageId: string) => {
      const { rt, api } = getCtx();
      await requireConfirmation(rt, {
        action: "project-asset image delete",
        target: imageId,
        summary: `Delete image ${imageId} from project asset ${projectAssetId}.`,
      });
      const data = await api.delete<{ ok: boolean }>(
        `/api/project-assets/${encodeURIComponent(projectAssetId)}/images/${encodeURIComponent(imageId)}`
      );
      emitResult(rt, data, () => `Deleted image ${imageId}`);
    });
}
