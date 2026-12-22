import { and, asc, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { characterOutfits, characters } from "../db/schema";
import { DeepSeekConfigError, generateCharacterOutfitPrompt } from "../lib/deepseek";
import { newId, nowIso } from "../lib/ids";

const createOutfitSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional().default(""),
  isDefault: z.boolean().optional(),
});

const updateOutfitSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  isDefault: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const generateOutfitPromptSchema = z.object({
  hint: z.string().optional().default(""),
});

export function registerCharacterOutfitRoutes(
  app: Hono,
  db: AppDb,
  fetchImpl: typeof fetch,
  helpers: {
    loadCharacterFull: (db: AppDb, id: string) => Promise<unknown>;
    ensureDefaultRefImage: (db: AppDb, characterId: string) => Promise<void>;
  }
) {
  app.post("/:id/outfits", async (c) => {
    const characterId = c.req.param("id");
    const existing = await db.query.characters.findFirst({
      where: eq(characters.id, characterId),
    });
    if (!existing) return c.json({ error: "Character not found" }, 404);

    const parsed = createOutfitSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const current = await db
      .select()
      .from(characterOutfits)
      .where(eq(characterOutfits.characterId, characterId));

    const isDefault = parsed.data.isDefault ?? current.length === 0;
    if (isDefault) {
      await db
        .update(characterOutfits)
        .set({ isDefault: false })
        .where(eq(characterOutfits.characterId, characterId));
    }

    const topOrder = current.reduce((m, o) => Math.max(m, o.sortOrder), -1);
    const now = nowIso();
    await db.insert(characterOutfits).values({
      id: newId("coft"),
      characterId,
      name: parsed.data.name,
      description: parsed.data.description,
      isDefault,
      sortOrder: topOrder + 1,
      createdAt: now,
      updatedAt: now,
    });
    await db
      .update(characters)
      .set({ updatedAt: now })
      .where(eq(characters.id, characterId));

    const updated = await helpers.loadCharacterFull(db, characterId);
    return c.json(updated, 201);
  });

  app.patch("/:id/outfits/:outfitId", async (c) => {
    const characterId = c.req.param("id");
    const outfitId = c.req.param("outfitId");
    const outfit = await db.query.characterOutfits.findFirst({
      where: and(
        eq(characterOutfits.id, outfitId),
        eq(characterOutfits.characterId, characterId)
      ),
    });
    if (!outfit) return c.json({ error: "Character outfit not found" }, 404);

    const parsed = updateOutfitSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    if (parsed.data.isDefault) {
      await db
        .update(characterOutfits)
        .set({ isDefault: false })
        .where(eq(characterOutfits.characterId, characterId));
    }

    const now = nowIso();
    await db
      .update(characterOutfits)
      .set({
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.description !== undefined
          ? { description: parsed.data.description }
          : {}),
        ...(parsed.data.isDefault !== undefined
          ? { isDefault: parsed.data.isDefault }
          : {}),
        ...(parsed.data.sortOrder !== undefined
          ? { sortOrder: parsed.data.sortOrder }
          : {}),
        updatedAt: now,
      })
      .where(eq(characterOutfits.id, outfitId));
    await db
      .update(characters)
      .set({ updatedAt: now })
      .where(eq(characters.id, characterId));

    const updated = await helpers.loadCharacterFull(db, characterId);
    return c.json(updated);
  });

  app.delete("/:id/outfits/:outfitId", async (c) => {
    const characterId = c.req.param("id");
    const outfitId = c.req.param("outfitId");
    const outfit = await db.query.characterOutfits.findFirst({
      where: and(
        eq(characterOutfits.id, outfitId),
        eq(characterOutfits.characterId, characterId)
      ),
    });
    if (!outfit) return c.json({ error: "Character outfit not found" }, 404);

    await db
      .delete(characterOutfits)
      .where(eq(characterOutfits.id, outfitId));

    if (outfit.isDefault) {
      const next = await db
        .select()
        .from(characterOutfits)
        .where(eq(characterOutfits.characterId, characterId))
        .orderBy(asc(characterOutfits.sortOrder), asc(characterOutfits.createdAt))
        .limit(1);
      if (next[0]) {
        await db
          .update(characterOutfits)
          .set({ isDefault: true })
          .where(eq(characterOutfits.id, next[0].id));
      }
    }

    await helpers.ensureDefaultRefImage(db, characterId);
    await db
      .update(characters)
      .set({ updatedAt: nowIso() })
      .where(eq(characters.id, characterId));

    const updated = await helpers.loadCharacterFull(db, characterId);
    return c.json(updated);
  });

  // 手动编辑后保存服装 prompt 文本（不调用 AI）
  app.put("/:id/outfits/:outfitId/prompt", async (c) => {
    const characterId = c.req.param("id");
    const outfitId = c.req.param("outfitId");
    const outfit = await db.query.characterOutfits.findFirst({
      where: and(
        eq(characterOutfits.id, outfitId),
        eq(characterOutfits.characterId, characterId)
      ),
    });
    if (!outfit) return c.json({ error: "Character outfit not found" }, 404);

    const body = z
      .object({ prompt: z.string() })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: body.error.flatten() }, 400);

    let hint = "";
    try {
      hint = JSON.parse(outfit.geminiPromptJson ?? "{}").hint ?? "";
    } catch {
      // ignore malformed legacy value
    }
    const now = nowIso();
    await db
      .update(characterOutfits)
      .set({
        geminiPromptJson: JSON.stringify({
          prompt: body.data.prompt,
          hint,
          updatedAt: now,
        }),
        updatedAt: now,
      })
      .where(eq(characterOutfits.id, outfitId));
    await db
      .update(characters)
      .set({ updatedAt: now })
      .where(eq(characters.id, characterId));

    return c.json(await helpers.loadCharacterFull(db, characterId));
  });

  app.post("/:id/outfits/:outfitId/generate-prompt", async (c) => {
    const characterId = c.req.param("id");
    const outfitId = c.req.param("outfitId");
    const existing = await db.query.characters.findFirst({
      where: eq(characters.id, characterId),
    });
    if (!existing) return c.json({ error: "Character not found" }, 404);

    const outfit = await db.query.characterOutfits.findFirst({
      where: and(
        eq(characterOutfits.id, outfitId),
        eq(characterOutfits.characterId, characterId)
      ),
    });
    if (!outfit) return c.json({ error: "Character outfit not found" }, 404);

    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = generateOutfitPromptSchema.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    try {
      const prompt = await generateCharacterOutfitPrompt(
        {
          characterName: existing.name,
          summary: existing.summary,
          description: existing.description,
          outfitName: outfit.name,
          outfitDescription: outfit.description,
          hint: parsed.data.hint,
        },
        fetchImpl
      );
      const now = nowIso();
      const record = {
        prompt,
        hint: parsed.data.hint.trim(),
        updatedAt: now,
      };
      await db
        .update(characterOutfits)
        .set({
          geminiPromptJson: JSON.stringify(record),
          updatedAt: now,
        })
        .where(eq(characterOutfits.id, outfitId));
      await db
        .update(characters)
        .set({ updatedAt: now })
        .where(eq(characters.id, characterId));

      const updated = await helpers.loadCharacterFull(db, characterId);
      return c.json(updated);
    } catch (err) {
      if (err instanceof DeepSeekConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "生成服装提示词失败";
      return c.json({ error: message }, 502);
    }
  });
}
