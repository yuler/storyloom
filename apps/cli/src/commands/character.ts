import { basename } from "node:path";
import type { Command } from "commander";
import { DryRunAbort, type ApiClient, type CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import { emitResult, formatTable, parseCsv, readTextInput } from "../io";

interface CharacterInfo {
  id: string;
  name: string;
  description?: string;
  summary?: string;
  voiceProfile?: string;
  images?: Array<{ id: string; label: string; kind: string }>;
  geminiPrompts?: { items?: unknown[] } | null;
}

export function registerCharacterCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const character = program
    .command("character")
    .description("Manage global characters, images, and prompts");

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
      const data = await api.get<CharacterInfo>(`/api/characters/${encodeURIComponent(id)}`);
      emitResult(rt, data);
    });

  character
    .command("create")
    .description("Create a new character (optionally linking it to a project)")
    .requiredOption("--name <name>", "Character name")
    .option("--description <text>", "Character description")
    .option("--summary <text>", "Short summary")
    .option("--voice-profile <text>", "Consistent voice/timbre description for H3 audio")
    .option("--project <projectId>", "Auto-link the new character to this project's cast")
    .action(async (opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = { name: opts.name };
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.summary !== undefined) body.summary = opts.summary;
      if (opts.voiceProfile !== undefined) body.voiceProfile = opts.voiceProfile;
      if (opts.project !== undefined) body.projectId = opts.project;
      const data = await api.post<CharacterInfo>("/api/characters", body);
      emitResult(rt, data, () => `Created character ${data.id} (${data.name})`);
    });

  character
    .command("update <id>")
    .description("Update character fields")
    .option("--name <name>", "Character name")
    .option("--description <text>", "Character description")
    .option("--summary <text>", "Short summary")
    .option("--voice-profile <text>", "Consistent voice/timbre description for H3 audio")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      const body: Record<string, unknown> = {};
      if (opts.name !== undefined) body.name = opts.name;
      if (opts.description !== undefined) body.description = opts.description;
      if (opts.summary !== undefined) body.summary = opts.summary;
      if (opts.voiceProfile !== undefined) body.voiceProfile = opts.voiceProfile;
      const data = await api.patch<CharacterInfo>(
        `/api/characters/${encodeURIComponent(id)}`,
        body
      );
      emitResult(rt, data, () => `Updated character ${data.id} (${data.name})`);
    });

  character
    .command("reorder <ids...>")
    .description("Reorder characters by listing IDs (space or comma separated)")
    .action(async (idsArgs: string[]) => {
      const { rt, api } = getCtx();
      const ids = idsArgs.flatMap((arg) => parseCsv(arg) ?? []);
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
        const existing = await api.get<CharacterInfo>(
          `/api/characters/${encodeURIComponent(id)}`
        );
        summary = `Permanently delete character "${existing.name}" (${id}) with ${existing.images?.length ?? 0} image(s).`;
      } catch {
        // Use generic summary
      }
      await requireConfirmation(rt, {
        action: "character delete",
        target: id,
        summary,
      });
      const data = await api.delete<{ ok: boolean }>(
        `/api/characters/${encodeURIComponent(id)}`
      );
      emitResult(rt, data, () => `Deleted character ${id}`);
    });

  character
    .command("generate-prompts <id>")
    .description("Generate Gemini character sheet prompt via AI text model")
    .option("--hint <text>", "Optional style hint", "")
    .action(async (id: string, opts) => {
      const { rt, api } = getCtx();
      try {
        const existing = await api.get<CharacterInfo>(
          `/api/characters/${encodeURIComponent(id)}`
        );
        if (existing.geminiPrompts?.items?.length) {
          await requireConfirmation(rt, {
            action: "character generate-prompts",
            target: id,
            summary: `Overwrite existing Gemini prompt(s) for character "${existing.name}" (${id}).`,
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
      const data = await api.post(
        `/api/characters/${encodeURIComponent(id)}/generate-prompts`,
        {
          hint: opts.hint ?? "",
        }
      );
      emitResult(rt, data);
    });

  // --- character prompt ---
  const prompt = character
    .command("prompt")
    .description("Manage character Gemini prompts (real, avatar, portrait)");

  prompt
    .command("set <characterId>")
    .description(
      "Set a custom Gemini prompt for a character (replaces prompts of the target kind)"
    )
    .option("--kind <kind>", "Prompt kind (real, avatar, portrait)", "real")
    .option("--prompt <text>", "Prompt text")
    .option("-f, --file <path>", "Read prompt from file or '-' for stdin")
    .option("--prompt-file <path>", "Alias of --file: read prompt from file or '-' for stdin")
    .option("--label <label>", "Optional display label for this prompt")
    .option("--key <key>", "Optional item key (defaults to kind)")
    .action(async (characterId: string, opts) => {
      const { rt, api } = getCtx();
      const kind = String(opts.kind || "real");
      if (kind !== "real" && kind !== "avatar" && kind !== "portrait") {
        throw new Error(`Invalid --kind "${kind}". Expected real, avatar, or portrait.`);
      }
      let text = "";
      const promptFile = opts.file ?? opts.promptFile;
      if (promptFile !== undefined) {
        text = (await readTextInput(rt, promptFile)).trim();
      } else if (opts.prompt !== undefined) {
        text = String(opts.prompt).trim();
      }
      if (!text) {
        throw new Error("Provide --prompt <text> or -f/--file <path>.");
      }

      const defaultLabels: Record<string, string> = {
        real: "真实照片",
        avatar: "Q 版头像",
        portrait: "人物定妆照",
      };
      const item = {
        key: opts.key?.trim() || kind,
        label: opts.label?.trim() || defaultLabels[kind],
        prompt: text,
      };
      const data = await api.put<CharacterInfo>(
        `/api/characters/${encodeURIComponent(characterId)}/prompts`,
        { kind, items: [item] }
      );
      emitResult(
        rt,
        data,
        () => `Saved ${kind} prompt for character ${data.id} (${data.name})`
      );
    });

  // --- character image ---
  const image = character.command("image").description("Manage character images");

  image
    .command("add <characterId> <filePath>")
    .description("Upload an image for a character")
    .option("--label <label>", "Image label")
    .option("--kind <kind>", "Image kind (real, avatar, portrait)", "portrait")
    .option("--default", "Set as default image")
    .action(async (characterId: string, filePath: string, opts) => {
      const { rt, api } = getCtx();
      const file = Bun.file(filePath);
      const form = new FormData();
      form.append("file", file, basename(filePath));
      form.append("label", opts.label ?? basename(filePath));
      form.append("kind", opts.kind);
      if (opts.default) form.append("isDefault", "true");
      const data = await api.postForm(
        `/api/characters/${encodeURIComponent(characterId)}/images`,
        form
      );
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
        `/api/characters/${encodeURIComponent(characterId)}/images/${encodeURIComponent(imageId)}`,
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
        `/api/characters/${encodeURIComponent(characterId)}/images/${encodeURIComponent(imageId)}`
      );
      emitResult(rt, data);
    });
}
