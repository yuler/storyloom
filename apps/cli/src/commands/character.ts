import { basename } from "node:path";
import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import { emitResult, formatTable, parseCsv } from "../io";

interface CharacterInfo {
  id: string;
  name: string;
  description?: string;
  summary?: string;
  outfit?: string;
  images?: Array<{ id: string; label: string; kind: string }>;
  outfits?: Array<{ id: string; name: string }>;
  geminiPrompts?: { items?: unknown[] } | null;
}

export function registerCharacterCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const character = program
    .command("character")
    .description("Manage global characters, images, outfits, and prompts");

  character
    .command("list")
    .description("List all characters")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.get<CharacterInfo[]>("/api/characters");
      emitResult(rt, data, () => {
        if (data.length === 0) return "No characters.";
        return formatTable(
          ["ID", "NAME", "IMAGES", "DESCRIPTION"],
          data.map((c) => [
            c.id,
            c.name,
            String(c.images?.length ?? 0),
            (c.summary || c.description || "").slice(0, 40),
          ])
        );
      });
    });

  character
    .command("get <id>")
    .description("Get character details")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const data = await api.get<CharacterInfo>(`/api/characters/${id}`);
      emitResult(rt, data);
    });

  character
    .command("create")
    .description("Create a new character")
    .requiredOption("--name <name>", "Character name")
    .option("--description <text>", "Character description")
    .option("--summary <text>", "Short summary")
    .option("--outfit <text>", "Outfit description")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { name: opts.name };
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.summary !== undefined) body.summary = opts.summary;
      if (opts.outfit !== undefined) body.outfit = opts.outfit;
      const data = await api.post<CharacterInfo>("/api/characters", body);
      emitResult(rt, data, () => `Created character ${data.id} (${data.name})`);
    });

  character
    .command("update <id>")
    .description("Update character fields")
    .option("--name <name>", "Character name")
    .option("--description <text>", "Character description")
    .option("--summary <text>", "Short summary")
    .option("--outfit <text>", "Outfit description")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.name !== undefined) body.name = opts.name;
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.summary !== undefined) body.summary = opts.summary;
      if (opts.outfit !== undefined) body.outfit = opts.outfit;
      const data = await api.patch<CharacterInfo>(`/api/characters/${id}`, body);
      emitResult(rt, data, () => `Updated character ${data.id} (${data.name})`);
    });

  character
    .command("reorder <ids>")
    .description("Reorder characters (comma-separated character IDs)")
    .action(async (idsArg: string) => {
      const { rt, api } = getCtx();
      const ids = parseCsv(idsArg) ?? [];
      const data = await api.put("/api/characters/order", { ids });
      emitResult(rt, data, () => `Reordered ${ids.length} character(s)`);
    });

  character
    .command("delete <id>")
    .description("Permanently delete a character and all its images")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      let summary = `Permanently delete character ${id} and all its images.`;
      try {
        const existing = await api.get<CharacterInfo>(`/api/characters/${id}`);
        summary = `Permanently delete character "${existing.name}" (${id}) with ${existing.images?.length ?? 0} image(s).`;
      } catch {
        // Use generic summary
      }
      await requireConfirmation(rt, {
        action: "character delete",
        target: id,
        summary,
      });
      const data = await api.delete<{ ok: boolean }>(`/api/characters/${id}`);
      emitResult(rt, data, () => `Deleted character ${id}`);
    });

  character
    .command("generate-prompts <id>")
    .description("Generate Gemini character sheet prompt via DeepSeek")
    .option("--hint <text>", "Optional style hint", "")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      try {
        const existing = await api.get<CharacterInfo>(`/api/characters/${id}`);
        if (existing.geminiPrompts?.items?.length) {
          await requireConfirmation(rt, {
            action: "character generate-prompts",
            target: id,
            summary: `Overwrite existing Gemini prompt(s) for character "${existing.name}" (${id}).`,
          });
        }
      } catch (err) {
        if (err instanceof Error && err.name === "CliError") throw err;
      }
      const data = await api.post(`/api/characters/${id}/generate-prompts`, {
        hint: opts.hint ?? "",
      });
      emitResult(rt, data);
    });

  // --- character image ---
  const image = character.command("image").description("Manage character images");

  image
    .command("add <characterId> <filePath>")
    .description("Upload an image for a character")
    .option("--label <label>", "Image label")
    .option("--kind <kind>", "Image kind (e.g. reference, portrait, detail, real, avatar, outfit)", "portrait")
    .option("--outfit-id <id>", "Optional outfit ID")
    .option("--default", "Set as default image")
    .action(async (characterId: string, filePath: string, opts) => {
      const { rt, api } = getCtx();
      const file = Bun.file(filePath);
      const form = new FormData();
      form.append("file", file, basename(filePath));
      form.append("label", opts.label ?? basename(filePath));
      form.append("kind", opts.kind);
      if (opts.outfitId) form.append("outfitId", opts.outfitId);
      if (opts.default) form.append("isDefault", "true");
      const data = await api.postForm(`/api/characters/${characterId}/images`, form);
      emitResult(rt, data);
    });

  image
    .command("update <characterId> <imageId>")
    .description("Update image label, kind, or default flag")
    .option("--label <label>", "New label")
    .option("--kind <kind>", "New kind")
    .option("--default", "Set as default image")
    .action(async (characterId: string, imageId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.label !== undefined) body.label = opts.label;
      if (opts.kind !== undefined) body.kind = opts.kind;
      if (opts.default) body.isDefault = true;
      const data = await api.patch(
        `/api/characters/${characterId}/images/${imageId}`,
        body
      );
      emitResult(rt, data);
    });

  image
    .command("delete <characterId> <imageId>")
    .description("Delete a character image")
    .action(async (characterId: string, imageId: string) => {
      const { rt, api } = getCtx();
      await requireConfirmation(rt, {
        action: "character image delete",
        target: `${characterId}/${imageId}`,
        summary: `Permanently delete image ${imageId} from character ${characterId}.`,
      });
      const data = await api.delete(
        `/api/characters/${characterId}/images/${imageId}`
      );
      emitResult(rt, data);
    });

  // --- character outfit ---
  const outfit = character.command("outfit").description("Manage character outfits");

  outfit
    .command("add <characterId>")
    .description("Add an outfit to a character")
    .requiredOption("--name <name>", "Outfit name")
    .option("--description <text>", "Outfit description", "")
    .option("--default", "Set as default outfit")
    .action(async (characterId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {
        name: opts.name,
        description: opts.description ?? "",
      };
      if (opts.default) body.isDefault = true;
      const data = await api.post(`/api/characters/${characterId}/outfits`, body);
      emitResult(rt, data);
    });

  outfit
    .command("update <characterId> <outfitId>")
    .description("Update a character outfit")
    .option("--name <name>", "Outfit name")
    .option("--description <text>", "Outfit description")
    .option("--default", "Set as default outfit")
    .action(async (characterId: string, outfitId: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.name !== undefined) body.name = opts.name;
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.default) body.isDefault = true;
      const data = await api.patch(
        `/api/characters/${characterId}/outfits/${outfitId}`,
        body
      );
      emitResult(rt, data);
    });

  outfit
    .command("delete <characterId> <outfitId>")
    .description("Delete a character outfit")
    .action(async (characterId: string, outfitId: string) => {
      const { rt, api } = getCtx();
      await requireConfirmation(rt, {
        action: "character outfit delete",
        target: `${characterId}/${outfitId}`,
        summary: `Permanently delete outfit ${outfitId} from character ${characterId}.`,
      });
      const data = await api.delete(
        `/api/characters/${characterId}/outfits/${outfitId}`
      );
      emitResult(rt, data);
    });

  outfit
    .command("generate-prompt <characterId> <outfitId>")
    .description("Generate Gemini prompt for a character outfit")
    .option("--hint <text>", "Optional style hint", "")
    .action(async (characterId: string, outfitId: string, opts) => {
      const { rt, api } = getCtx();
      const data = await api.post(
        `/api/characters/${characterId}/outfits/${outfitId}/generate-prompt`,
        { hint: opts.hint ?? "" }
      );
      emitResult(rt, data);
    });
}
