import {
  CHARACTER_IMAGE_KIND_LABELS,
  CHARACTER_PROMPT_SLOTS,
  CharacterGeminiPromptsSchema,
  CharacterImageKindSchema,
  CharacterPromptTargetSchema,
  MAX_REAL_IMAGES,
  type ProjectCastMember,
  resolveUploadedPortraitLabel,
} from "@storyloom/shared";
import { and, asc, eq, inArray, max } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { assets, characterImages, characters, projects } from "../db/schema";
import { saveUploadedFile } from "../lib/assets";
import {
  generateCharacterGeminiPrompt,
  generateCharacterVoiceProfile,
  refineAvatarHint,
} from "../lib/deepseek";
import { TextModelConfigError } from "../lib/textModel";
import { newId, nowIso, parseJson } from "../lib/ids";

const createCharacterSchema = z.object({
  name: z.string().trim().min(1),
  summary: z.string().optional().default(""),
  description: z.string().optional().default(""),
  voiceProfile: z.string().optional().default(""),
  projectId: z.string().trim().min(1).optional(),
});

const updateCharacterSchema = z.object({
  name: z.string().trim().min(1).optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  voiceProfile: z.string().optional(),
});

const reorderCharactersSchema = z.object({
  ids: z.array(z.string()),
});

const updateImageSchema = z.object({
  kind: CharacterImageKindSchema.optional(),
  label: z.string().trim().min(1).optional(),
  isDefault: z.boolean().optional(),
});

const generatePromptsSchema = z.object({
  target: CharacterPromptTargetSchema.optional().default("portrait"),
  itemKey: z.string().trim().min(1).optional(),
  label: z.string().trim().min(1).optional(),
  hint: z.string().optional().default(""),
});

const savePromptGroupSchema = z.object({
  kind: CharacterPromptTargetSchema,
  items: z.array(
    z.object({
      key: z.string().trim().min(1),
      label: z.string().trim().min(1),
      prompt: z.string(),
    })
  ),
});

const REAL_LIMIT_ERROR = `每个角色最多 ${MAX_REAL_IMAGES} 张真实照片`;

async function countRealImages(db: AppDb, characterId: string) {
  const rows = await db
    .select()
    .from(characterImages)
    .where(
      and(
        eq(characterImages.characterId, characterId),
        eq(characterImages.kind, "real")
      )
    );
  return rows.length;
}

function parseGeminiPrompts(raw: string | null | undefined) {
  if (!raw) return null;
  const obj = parseJson<Record<string, unknown> | null>(raw, null);
  if (!obj || typeof obj !== "object") return null;
  // Drop legacy "outfit" prompt items so existing rows stay valid.
  const filtered = Array.isArray(obj.items)
    ? {
        ...obj,
        items: obj.items.filter(
          (item) =>
            item &&
            typeof item === "object" &&
            (item as { kind?: unknown }).kind !== "outfit"
        ),
      }
    : obj;
  const parsed = CharacterGeminiPromptsSchema.safeParse(filtered);
  return parsed.success ? parsed.data : null;
}

function toCharacterDto(
  row: typeof characters.$inferSelect,
  imgs: Array<typeof characterImages.$inferSelect>
) {
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    description: row.description,
    voiceProfile: row.voiceProfile,
    sortOrder: row.sortOrder,
    geminiPrompts: parseGeminiPrompts(row.geminiPromptsJson),
    outfits: [],
    images: imgs.map((img) => ({
      ...img,
      kind: img.kind === "outfit" ? "portrait" : img.kind,
      assetUrl: `/api/assets/${img.assetId}/file`,
    })),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function loadCharacterFull(db: AppDb, id: string) {
  const row = await db.query.characters.findFirst({
    where: eq(characters.id, id),
  });
  if (!row) return null;
  const imgs = await db
    .select()
    .from(characterImages)
    .where(eq(characterImages.characterId, id))
    .orderBy(asc(characterImages.createdAt));

  return toCharacterDto(row, imgs);
}

async function ensureDefaultRefImage(db: AppDb, characterId: string) {
  const remaining = await db
    .select()
    .from(characterImages)
    .where(eq(characterImages.characterId, characterId))
    .orderBy(asc(characterImages.createdAt));
  if (remaining.some((img) => img.isDefault)) return;
  const next = remaining.find((i) => i.kind === "portrait");
  if (next) {
    await db
      .update(characterImages)
      .set({ isDefault: true })
      .where(eq(characterImages.id, next.id));
  }
}

export function createCharactersRoutes(
  db: AppDb,
  fetchImpl: typeof fetch = fetch
) {
  const app = new Hono();

  app.get("/", async (c) => {
    const [rows, allImages] = await Promise.all([
      db
        .select()
        .from(characters)
        .orderBy(asc(characters.sortOrder), asc(characters.createdAt)),
      db
        .select()
        .from(characterImages)
        .orderBy(asc(characterImages.createdAt)),
    ]);

    const imagesByChar = new Map<string, typeof allImages>();
    for (const img of allImages) {
      const list = imagesByChar.get(img.characterId) ?? [];
      list.push(img);
      imagesByChar.set(img.characterId, list);
    }

    return c.json(
      rows.map((row) => toCharacterDto(row, imagesByChar.get(row.id) ?? []))
    );
  });

  app.post("/", async (c) => {
    const parsed = createCharacterSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    let targetProject: typeof projects.$inferSelect | undefined;
    if (parsed.data.projectId) {
      targetProject = await db.query.projects.findFirst({
        where: eq(projects.id, parsed.data.projectId),
      });
      if (!targetProject) {
        return c.json({ error: "Project not found" }, 404);
      }
    }

    const now = nowIso();
    const id = newId("chr");
    const [{ top }] = await db
      .select({ top: max(characters.sortOrder) })
      .from(characters);
    await db.insert(characters).values({
      id,
      name: parsed.data.name,
      summary: parsed.data.summary,
      description: parsed.data.description,
      voiceProfile: parsed.data.voiceProfile,
      sortOrder: (top ?? -1) + 1,
      createdAt: now,
      updatedAt: now,
    });

    if (targetProject) {
      const prevCast = parseJson<ProjectCastMember[]>(
        targetProject.castJson,
        []
      );
      if (!prevCast.some((m) => m.characterId === id)) {
        const nextCast: ProjectCastMember[] = [...prevCast, { characterId: id }];
        await db
          .update(projects)
          .set({ castJson: JSON.stringify(nextCast), updatedAt: now })
          .where(eq(projects.id, targetProject.id));
      }
    }

    const created = await loadCharacterFull(db, id);
    return c.json(created, 201);
  });

  app.put("/order", async (c) => {
    const parsed = reorderCharactersSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    for (const [index, id] of parsed.data.ids.entries()) {
      await db
        .update(characters)
        .set({ sortOrder: index })
        .where(eq(characters.id, id));
    }
    return c.json({ ok: true });
  });

  app.get("/:id", async (c) => {
    const item = await loadCharacterFull(db, c.req.param("id"));
    if (!item) return c.json({ error: "Character not found" }, 404);
    return c.json(item);
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.characters.findFirst({
      where: eq(characters.id, id),
    });
    if (!existing) return c.json({ error: "Character not found" }, 404);

    const parsed = updateCharacterSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    await db
      .update(characters)
      .set({
        ...parsed.data,
        updatedAt: nowIso(),
      })
      .where(eq(characters.id, id));

    const updated = await loadCharacterFull(db, id);
    return c.json(updated);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.characters.findFirst({
      where: eq(characters.id, id),
    });
    if (!existing) return c.json({ error: "Character not found" }, 404);
    await db.delete(characters).where(eq(characters.id, id));

    // Clean removed character out of any project cast lists.
    const allProjects = await db.select().from(projects);
    const now = nowIso();
    for (const proj of allProjects) {
      const cast = parseJson<ProjectCastMember[]>(proj.castJson, []);
      if (cast.some((m) => m.characterId === id)) {
        const filtered = cast.filter((m) => m.characterId !== id);
        await db
          .update(projects)
          .set({ castJson: JSON.stringify(filtered), updatedAt: now })
          .where(eq(projects.id, proj.id));
      }
    }

    return c.json({ ok: true });
  });

  app.post("/:id/generate-prompts", async (c) => {
    const id = c.req.param("id");
    const full = await loadCharacterFull(db, id);
    if (!full) return c.json({ error: "Character not found" }, 404);

    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = generatePromptsSchema.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    try {
      const generatedItem = await generateCharacterGeminiPrompt(
        {
          name: full.name,
          summary: full.summary,
          description: full.description,
          target: parsed.data.target,
          itemKey: parsed.data.itemKey,
          label: parsed.data.label,
          hint: parsed.data.hint,
        },
        fetchImpl
      );

      const prevItems = full.geminiPrompts?.items ?? [];
      const existsIdx = prevItems.findIndex(
        (item) => item.key === generatedItem.key
      );
      const mergedItems =
        existsIdx >= 0
          ? prevItems.map((item, i) => (i === existsIdx ? generatedItem : item))
          : [...prevItems, generatedItem];

      const now = nowIso();
      const record = {
        items: mergedItems,
        language: "zh" as const,
        hint: parsed.data.hint.trim(),
        updatedAt: now,
      };

      await db
        .update(characters)
        .set({
          geminiPromptsJson: JSON.stringify(record),
          updatedAt: now,
        })
        .where(eq(characters.id, id));

      const updated = await loadCharacterFull(db, id);
      return c.json(updated);
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "生成 Gemini 提示词失败";
      return c.json({ error: message }, 502);
    }
  });

  // 手动编辑后保存 prompt 文本（不调用 AI）
  app.put("/:id/prompts/:target", async (c) => {
    const id = c.req.param("id");
    const target = CharacterPromptTargetSchema.safeParse(c.req.param("target"));
    if (!target.success) return c.json({ error: "Invalid prompt target" }, 400);
    const full = await loadCharacterFull(db, id);
    if (!full) return c.json({ error: "Character not found" }, 404);

    const body = z
      .object({ prompt: z.string() })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: body.error.flatten() }, 400);

    const slot = CHARACTER_PROMPT_SLOTS.find((s) => s.key === target.data)!;
    const prevItems = full.geminiPrompts?.items ?? [];
    const now = nowIso();
    const existing = prevItems.find((item) => item.key === slot.key);
    const nextItem = {
      key: slot.key,
      label: existing?.label ?? slot.label,
      kind: existing?.kind ?? slot.kind,
      prompt: body.data.prompt,
    };
    const items = existing
      ? prevItems.map((item) => (item.key === slot.key ? nextItem : item))
      : [...prevItems, nextItem];

    await db
      .update(characters)
      .set({
        geminiPromptsJson: JSON.stringify({
          items,
          language: full.geminiPrompts?.language ?? "zh",
          hint: full.geminiPrompts?.hint ?? "",
          updatedAt: now,
        }),
        updatedAt: now,
      })
      .where(eq(characters.id, id));

    return c.json(await loadCharacterFull(db, id));
  });

  // 批量保存某一类（portrait / avatar）的多条 prompt
  app.put("/:id/prompts", async (c) => {
    const id = c.req.param("id");
    const full = await loadCharacterFull(db, id);
    if (!full) return c.json({ error: "Character not found" }, 404);

    const parsed = savePromptGroupSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { kind, items: nextGroup } = parsed.data;
    const prevItems = full.geminiPrompts?.items ?? [];
    const kept = prevItems.filter((item) => {
      if (item.kind === kind) return false;
      if (kind === "portrait" && item.key === "character_sheet") return false;
      return true;
    });
    const merged = [
      ...kept,
      ...nextGroup.map((item) => ({
        key: item.key,
        label: item.label,
        kind,
        prompt: item.prompt,
      })),
    ];

    const now = nowIso();
    await db
      .update(characters)
      .set({
        geminiPromptsJson: JSON.stringify({
          items: merged,
          language: full.geminiPrompts?.language ?? "zh",
          hint: full.geminiPrompts?.hint ?? "",
          updatedAt: now,
        }),
        updatedAt: now,
      })
      .where(eq(characters.id, id));

    return c.json(await loadCharacterFull(db, id));
  });

  app.post("/:id/refine-hint", async (c) => {
    const id = c.req.param("id");
    const full = await loadCharacterFull(db, id);
    if (!full) return c.json({ error: "Character not found" }, 404);

    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({ hint: z.string().optional().default("") })
      .safeParse(rawBody);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    try {
      const hint = await refineAvatarHint(
        {
          name: full.name,
          summary: full.summary,
          description: full.description,
          hint: parsed.data.hint,
        },
        fetchImpl
      );
      return c.json({ hint });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message = err instanceof Error ? err.message : "优化描述失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/generate-voice-profile", async (c) => {
    const id = c.req.param("id");
    const full = await loadCharacterFull(db, id);
    if (!full) return c.json({ error: "Character not found" }, 404);

    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        name: z.string().optional(),
        summary: z.string().optional(),
        description: z.string().optional(),
        currentVoiceProfile: z.string().optional(),
      })
      .safeParse(rawBody);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    try {
      const voiceProfile = await generateCharacterVoiceProfile(
        {
          name: parsed.data.name?.trim() || full.name,
          summary: parsed.data.summary ?? full.summary,
          description: parsed.data.description ?? full.description,
          currentVoiceProfile: parsed.data.currentVoiceProfile ?? full.voiceProfile,
        },
        fetchImpl
      );
      return c.json({ voiceProfile });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message = err instanceof Error ? err.message : "生成声线设定失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/images", async (c) => {
    const characterId = c.req.param("id");
    const existing = await db.query.characters.findFirst({
      where: eq(characters.id, characterId),
    });
    if (!existing) return c.json({ error: "Character not found" }, 404);

    const body = await c.req.parseBody();
    const file = body.file;
    const existingAssetId =
      typeof body.assetId === "string" ? body.assetId.trim() : "";
    if (!(file instanceof File) && !existingAssetId) {
      return c.json({ error: "Missing multipart field 'file' or 'assetId'" }, 400);
    }

    let existingAsset: (typeof assets.$inferSelect) | undefined;
    if (!(file instanceof File) && existingAssetId) {
      existingAsset = await db.query.assets.findFirst({
        where: eq(assets.id, existingAssetId),
      });
      if (!existingAsset) {
        return c.json({ error: "Asset not found" }, 404);
      }
    }

    const kindParsed = CharacterImageKindSchema.safeParse(body.kind ?? "real");
    if (!kindParsed.success) {
      return c.json({ error: "Invalid 'kind'" }, 400);
    }
    const kind = kindParsed.data;
    const replaceExisting =
      body.replace === "true" || body.replace === "1";
    const replaceImageId =
      typeof body.replaceImageId === "string" ? body.replaceImageId.trim() : "";

    let replacedImage:
      | (typeof characterImages.$inferSelect)
      | undefined;
    if (replaceImageId) {
      replacedImage = await db.query.characterImages.findFirst({
        where: and(
          eq(characterImages.id, replaceImageId),
          eq(characterImages.characterId, characterId)
        ),
      });
      if (replacedImage) {
        await db
          .delete(characterImages)
          .where(
            and(
              eq(characterImages.id, replacedImage.id),
              eq(characterImages.characterId, characterId)
            )
          );
      }
    } else if (kind === "avatar" || replaceExisting) {
      const kindsToDelete =
        kind === "portrait" ? ["portrait", "outfit"] : [kind];
      await db
        .delete(characterImages)
        .where(
          and(
            eq(characterImages.characterId, characterId),
            inArray(characterImages.kind, kindsToDelete)
          )
        );
    }

    if (
      kind === "real" &&
      (await countRealImages(db, characterId)) >= MAX_REAL_IMAGES
    ) {
      return c.json({ error: REAL_LIMIT_ERROR }, 400);
    }

    const currentImages = await db
      .select()
      .from(characterImages)
      .where(eq(characterImages.characterId, characterId));

    const defaultLabel = CHARACTER_IMAGE_KIND_LABELS[kind];
    const rawLabel = typeof body.label === "string" ? body.label.trim() : "";
    const effectiveRawLabel =
      rawLabel || replacedImage?.label?.trim() || "";
    const label =
      kind === "portrait"
        ? resolveUploadedPortraitLabel({
            character: {
              geminiPrompts: parseGeminiPrompts(existing.geminiPromptsJson),
            },
            existingPortraitLabels: currentImages
              .filter((i) => i.kind === "portrait" || i.kind === "outfit")
              .map((i) => i.label),
            incomingLabel: effectiveRawLabel,
            fallbackLabel: defaultLabel,
          })
        : effectiveRawLabel || defaultLabel;
    const wantDefault =
      body.isDefault === "true" ||
      body.isDefault === "1" ||
      Boolean(replacedImage?.isDefault);

    const hasDefaultPortrait = currentImages.some(
      (i) => i.isDefault && i.kind === "portrait"
    );
    const isDefault = wantDefault || (kind === "portrait" && !hasDefaultPortrait);

    if (isDefault) {
      await db
        .update(characterImages)
        .set({ isDefault: false })
        .where(eq(characterImages.characterId, characterId));
    }

    const asset =
      file instanceof File ? await saveUploadedFile(db, file) : existingAsset!;
    const id = newId("cimg");
    const now = nowIso();
    await db.insert(characterImages).values({
      id,
      characterId,
      outfitId: null,
      kind,
      label,
      assetId: asset.id,
      isDefault,
      createdAt: now,
    });
    await db
      .update(characters)
      .set({ updatedAt: now })
      .where(eq(characters.id, characterId));

    const updated = await loadCharacterFull(db, characterId);
    return c.json(updated, 201);
  });

  app.patch("/:id/images/:imageId", async (c) => {
    const characterId = c.req.param("id");
    const imageId = c.req.param("imageId");
    const img = await db.query.characterImages.findFirst({
      where: and(
        eq(characterImages.id, imageId),
        eq(characterImages.characterId, characterId)
      ),
    });
    if (!img) return c.json({ error: "Character image not found" }, 404);

    const parsed = updateImageSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const nextKind = parsed.data.kind ?? img.kind;
    if (
      nextKind === "real" &&
      img.kind !== "real" &&
      (await countRealImages(db, characterId)) >= MAX_REAL_IMAGES
    ) {
      return c.json({ error: REAL_LIMIT_ERROR }, 400);
    }

    if (parsed.data.isDefault) {
      await db
        .update(characterImages)
        .set({ isDefault: false })
        .where(eq(characterImages.characterId, characterId));
    }

    await db
      .update(characterImages)
      .set({
        ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
        ...(parsed.data.label !== undefined ? { label: parsed.data.label } : {}),
        ...(parsed.data.isDefault !== undefined
          ? { isDefault: parsed.data.isDefault }
          : {}),
      })
      .where(eq(characterImages.id, imageId));

    await db
      .update(characters)
      .set({ updatedAt: nowIso() })
      .where(eq(characters.id, characterId));

    const updated = await loadCharacterFull(db, characterId);
    return c.json(updated);
  });

  app.delete("/:id/images/:imageId", async (c) => {
    const characterId = c.req.param("id");
    const imageId = c.req.param("imageId");
    const img = await db.query.characterImages.findFirst({
      where: and(
        eq(characterImages.id, imageId),
        eq(characterImages.characterId, characterId)
      ),
    });
    if (!img) return c.json({ error: "Character image not found" }, 404);

    await db.delete(characterImages).where(eq(characterImages.id, imageId));

    if (img.isDefault) {
      await ensureDefaultRefImage(db, characterId);
    }

    const updated = await loadCharacterFull(db, characterId);
    return c.json(updated);
  });

  return app;
}
