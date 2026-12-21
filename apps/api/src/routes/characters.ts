import {
  CharacterGeminiPromptsSchema,
  CharacterImageKindSchema,
  MAX_REFERENCE_IMAGES,
} from "@storyloom/shared";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { characterImages, characters } from "../db/schema";
import { saveUploadedFile } from "../lib/assets";
import {
  DeepSeekConfigError,
  generateCharacterGeminiPrompts,
} from "../lib/deepseek";
import { newId, nowIso, parseJson } from "../lib/ids";

const createCharacterSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional().default(""),
  outfit: z.string().optional().default(""),
});

const updateCharacterSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  outfit: z.string().optional(),
});

const updateImageSchema = z.object({
  kind: CharacterImageKindSchema.optional(),
  label: z.string().trim().min(1).optional(),
  isDefault: z.boolean().optional(),
});

const generatePromptsSchema = z.object({
  hint: z.string().optional().default(""),
});

const REFERENCE_LIMIT_ERROR = `每个角色最多 ${MAX_REFERENCE_IMAGES} 张参考图`;

async function countReferenceImages(db: AppDb, characterId: string) {
  const rows = await db
    .select()
    .from(characterImages)
    .where(
      and(
        eq(characterImages.characterId, characterId),
        eq(characterImages.kind, "reference")
      )
    );
  return rows.length;
}

function parseGeminiPrompts(raw: string | null | undefined) {
  if (!raw) return null;
  const parsed = CharacterGeminiPromptsSchema.safeParse(parseJson(raw, null));
  return parsed.success ? parsed.data : null;
}

function toCharacterDto(
  row: typeof characters.$inferSelect,
  imgs: Array<typeof characterImages.$inferSelect>
) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    outfit: row.outfit,
    geminiPrompts: parseGeminiPrompts(row.geminiPromptsJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    images: imgs.map((img) => ({
      ...img,
      assetUrl: `/api/assets/${img.assetId}/file`,
    })),
  };
}

async function loadCharacterWithImages(db: AppDb, id: string) {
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

export function createCharactersRoutes(
  db: AppDb,
  fetchImpl: typeof fetch = fetch
) {
  const app = new Hono();

  app.get("/", async (c) => {
    const rows = await db
      .select()
      .from(characters)
      .orderBy(asc(characters.createdAt));
    const allImages = await db
      .select()
      .from(characterImages)
      .orderBy(asc(characterImages.createdAt));

    const byChar = new Map<string, typeof allImages>();
    for (const img of allImages) {
      const list = byChar.get(img.characterId) ?? [];
      list.push(img);
      byChar.set(img.characterId, list);
    }

    return c.json(rows.map((row) => toCharacterDto(row, byChar.get(row.id) ?? [])));
  });

  app.post("/", async (c) => {
    const parsed = createCharacterSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const now = nowIso();
    const id = newId("chr");
    await db.insert(characters).values({
      id,
      name: parsed.data.name,
      description: parsed.data.description,
      outfit: parsed.data.outfit,
      createdAt: now,
      updatedAt: now,
    });

    const created = await loadCharacterWithImages(db, id);
    return c.json(created, 201);
  });

  app.get("/:id", async (c) => {
    const item = await loadCharacterWithImages(db, c.req.param("id"));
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

    const updated = await loadCharacterWithImages(db, id);
    return c.json(updated);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.characters.findFirst({
      where: eq(characters.id, id),
    });
    if (!existing) return c.json({ error: "Character not found" }, 404);
    await db.delete(characters).where(eq(characters.id, id));
    return c.json({ ok: true });
  });

  app.post("/:id/generate-prompts", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.characters.findFirst({
      where: eq(characters.id, id),
    });
    if (!existing) return c.json({ error: "Character not found" }, 404);

    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = generatePromptsSchema.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    try {
      const generated = await generateCharacterGeminiPrompts(
        {
          name: existing.name,
          description: existing.description,
          outfit: existing.outfit,
          hint: parsed.data.hint,
        },
        fetchImpl
      );

      const now = nowIso();
      const record = {
        items: generated,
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

      const updated = await loadCharacterWithImages(db, id);
      return c.json(updated);
    } catch (err) {
      if (err instanceof DeepSeekConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "生成 Gemini 提示词失败";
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
    if (!(file instanceof File)) {
      return c.json({ error: "Missing multipart field 'file'" }, 400);
    }

    const kindParsed = CharacterImageKindSchema.safeParse(
      body.kind ?? "reference"
    );
    if (!kindParsed.success) {
      return c.json({ error: "Invalid 'kind'" }, 400);
    }
    const kind = kindParsed.data;
    if (
      kind === "reference" &&
      (await countReferenceImages(db, characterId)) >= MAX_REFERENCE_IMAGES
    ) {
      return c.json({ error: REFERENCE_LIMIT_ERROR }, 400);
    }

    const label =
      typeof body.label === "string" && body.label.trim()
        ? body.label.trim()
        : "默认形象";
    const wantDefault = body.isDefault === "true" || body.isDefault === "1";

    const currentImages = await db
      .select()
      .from(characterImages)
      .where(eq(characterImages.characterId, characterId));

    const isDefault = wantDefault || currentImages.length === 0;
    if (isDefault) {
      await db
        .update(characterImages)
        .set({ isDefault: false })
        .where(eq(characterImages.characterId, characterId));
    }

    const asset = await saveUploadedFile(db, file);
    const id = newId("cimg");
    await db.insert(characterImages).values({
      id,
      characterId,
      kind,
      label,
      assetId: asset.id,
      isDefault,
      createdAt: nowIso(),
    });
    await db
      .update(characters)
      .set({ updatedAt: nowIso() })
      .where(eq(characters.id, characterId));

    const updated = await loadCharacterWithImages(db, characterId);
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

    if (
      parsed.data.kind === "reference" &&
      img.kind !== "reference" &&
      (await countReferenceImages(db, characterId)) >= MAX_REFERENCE_IMAGES
    ) {
      return c.json({ error: REFERENCE_LIMIT_ERROR }, 400);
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

    const updated = await loadCharacterWithImages(db, characterId);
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
      const next = await db
        .select()
        .from(characterImages)
        .where(eq(characterImages.characterId, characterId))
        .orderBy(asc(characterImages.createdAt))
        .limit(1);
      if (next[0]) {
        await db
          .update(characterImages)
          .set({ isDefault: true })
          .where(eq(characterImages.id, next[0].id));
      }
    }

    const updated = await loadCharacterWithImages(db, characterId);
    return c.json(updated);
  });

  return app;
}
