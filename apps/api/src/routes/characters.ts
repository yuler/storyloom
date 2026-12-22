import {
  CHARACTER_IMAGE_KIND_LABELS,
  CHARACTER_PROMPT_SLOTS,
  CharacterGeminiPromptsSchema,
  CharacterImageKindSchema,
  CharacterOutfitPromptSchema,
  CharacterPromptTargetSchema,
  MAX_REAL_IMAGES,
  resolveCharacterOutfitText,
} from "@storyloom/shared";
import { and, asc, eq, max } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { characterImages, characterOutfits, characters } from "../db/schema";
import { saveUploadedFile } from "../lib/assets";
import {
  DeepSeekConfigError,
  generateCharacterGeminiPrompt,
  refineAvatarHint,
} from "../lib/deepseek";
import { newId, nowIso, parseJson } from "../lib/ids";
import { registerCharacterOutfitRoutes } from "./characterOutfits";

const createCharacterSchema = z.object({
  name: z.string().trim().min(1),
  summary: z.string().optional().default(""),
  description: z.string().optional().default(""),
});

const updateCharacterSchema = z.object({
  name: z.string().trim().min(1).optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
});

const reorderCharactersSchema = z.object({
  ids: z.array(z.string()),
});

const updateImageSchema = z.object({
  kind: CharacterImageKindSchema.optional(),
  outfitId: z.string().nullable().optional(),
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
  const parsed = CharacterGeminiPromptsSchema.safeParse(parseJson(raw, null));
  return parsed.success ? parsed.data : null;
}

function parseOutfitPrompt(raw: string | null | undefined) {
  if (!raw) return null;
  const parsed = CharacterOutfitPromptSchema.safeParse(parseJson(raw, null));
  return parsed.success ? parsed.data : null;
}

function toOutfitDto(row: typeof characterOutfits.$inferSelect) {
  return {
    id: row.id,
    characterId: row.characterId,
    name: row.name,
    description: row.description,
    geminiPrompt: parseOutfitPrompt(row.geminiPromptJson),
    isDefault: row.isDefault,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toCharacterDto(
  row: typeof characters.$inferSelect,
  outfits: Array<typeof characterOutfits.$inferSelect>,
  imgs: Array<typeof characterImages.$inferSelect>
) {
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    description: row.description,
    sortOrder: row.sortOrder,
    geminiPrompts: parseGeminiPrompts(row.geminiPromptsJson),
    outfits: outfits.map(toOutfitDto),
    images: imgs.map((img) => ({
      ...img,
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
  const [outfits, imgs] = await Promise.all([
    db
      .select()
      .from(characterOutfits)
      .where(eq(characterOutfits.characterId, id))
      .orderBy(asc(characterOutfits.sortOrder), asc(characterOutfits.createdAt)),
    db
      .select()
      .from(characterImages)
      .where(eq(characterImages.characterId, id))
      .orderBy(asc(characterImages.createdAt)),
  ]);

  return toCharacterDto(row, outfits, imgs);
}

async function ensureDefaultRefImage(db: AppDb, characterId: string) {
  const remaining = await db
    .select()
    .from(characterImages)
    .where(eq(characterImages.characterId, characterId))
    .orderBy(asc(characterImages.createdAt));
  if (remaining.some((img) => img.isDefault)) return;
  const next =
    remaining.find((i) => i.kind === "portrait") ??
    remaining.find((i) => i.kind === "outfit");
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
    const [rows, allOutfits, allImages] = await Promise.all([
      db
        .select()
        .from(characters)
        .orderBy(asc(characters.sortOrder), asc(characters.createdAt)),
      db
        .select()
        .from(characterOutfits)
        .orderBy(asc(characterOutfits.sortOrder), asc(characterOutfits.createdAt)),
      db
        .select()
        .from(characterImages)
        .orderBy(asc(characterImages.createdAt)),
    ]);

    const outfitsByChar = new Map<string, typeof allOutfits>();
    for (const o of allOutfits) {
      const list = outfitsByChar.get(o.characterId) ?? [];
      list.push(o);
      outfitsByChar.set(o.characterId, list);
    }

    const imagesByChar = new Map<string, typeof allImages>();
    for (const img of allImages) {
      const list = imagesByChar.get(img.characterId) ?? [];
      list.push(img);
      imagesByChar.set(img.characterId, list);
    }

    return c.json(
      rows.map((row) =>
        toCharacterDto(
          row,
          outfitsByChar.get(row.id) ?? [],
          imagesByChar.get(row.id) ?? []
        )
      )
    );
  });

  app.post("/", async (c) => {
    const parsed = createCharacterSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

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
      sortOrder: (top ?? -1) + 1,
      createdAt: now,
      updatedAt: now,
    });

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
          outfitSummary: resolveCharacterOutfitText({ outfits: full.outfits }),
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
      if (err instanceof DeepSeekConfigError) {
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

  // 批量保存某一类（portrait / outfit / avatar）的多条 prompt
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
      if (err instanceof DeepSeekConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message = err instanceof Error ? err.message : "优化描述失败";
      return c.json({ error: message }, 502);
    }
  });

  registerCharacterOutfitRoutes(app, db, fetchImpl, {
    loadCharacterFull,
    ensureDefaultRefImage,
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

    const kindParsed = CharacterImageKindSchema.safeParse(body.kind ?? "real");
    if (!kindParsed.success) {
      return c.json({ error: "Invalid 'kind'" }, 400);
    }
    const kind = kindParsed.data;

    if (
      kind === "real" &&
      (await countRealImages(db, characterId)) >= MAX_REAL_IMAGES
    ) {
      return c.json({ error: REAL_LIMIT_ERROR }, 400);
    }

    let outfitId: string | null = null;
    let outfitName: string | null = null;
    if (kind === "outfit") {
      const rawOutfitId =
        typeof body.outfitId === "string" ? body.outfitId.trim() : "";
      if (rawOutfitId) {
        const outfit = await db.query.characterOutfits.findFirst({
          where: and(
            eq(characterOutfits.id, rawOutfitId),
            eq(characterOutfits.characterId, characterId)
          ),
        });
        if (!outfit) {
          return c.json({ error: "关联的服装不存在" }, 400);
        }
        outfitId = outfit.id;
        outfitName = outfit.name;
      } else {
        // 未显式指定 outfitId 时自动挂到默认服装（若无则自动创建）
        const outfits = await db
          .select()
          .from(characterOutfits)
          .where(eq(characterOutfits.characterId, characterId))
          .orderBy(
            asc(characterOutfits.sortOrder),
            asc(characterOutfits.createdAt)
          );
        const fallback = outfits.find((o) => o.isDefault) ?? outfits[0];
        if (fallback) {
          outfitId = fallback.id;
          outfitName = fallback.name;
        } else {
          const newOutfitId = newId("out");
          const now = nowIso();
          await db.insert(characterOutfits).values({
            id: newOutfitId,
            characterId,
            name: "默认服装",
            description: "",
            isDefault: true,
            sortOrder: 0,
            createdAt: now,
            updatedAt: now,
          });
          outfitId = newOutfitId;
          outfitName = "服装照片";
        }
      }
    }

    if (kind === "avatar") {
      await db
        .delete(characterImages)
        .where(
          and(
            eq(characterImages.characterId, characterId),
            eq(characterImages.kind, "avatar")
          )
        );
    }

    const defaultLabel = outfitName ?? CHARACTER_IMAGE_KIND_LABELS[kind];
    const label =
      typeof body.label === "string" && body.label.trim()
        ? body.label.trim()
        : defaultLabel;
    const wantDefault = body.isDefault === "true" || body.isDefault === "1";

    const currentImages = await db
      .select()
      .from(characterImages)
      .where(eq(characterImages.characterId, characterId));

    const isRefKind = kind === "portrait" || kind === "outfit";
    const hasDefaultRef = currentImages.some(
      (i) => i.isDefault && (i.kind === "portrait" || i.kind === "outfit")
    );
    const isDefault = wantDefault || (isRefKind && !hasDefaultRef);

    if (isDefault) {
      await db
        .update(characterImages)
        .set({ isDefault: false })
        .where(eq(characterImages.characterId, characterId));
    }

    const asset = await saveUploadedFile(db, file);
    const id = newId("cimg");
    const now = nowIso();
    await db.insert(characterImages).values({
      id,
      characterId,
      outfitId,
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
        ...(parsed.data.outfitId !== undefined
          ? { outfitId: parsed.data.outfitId }
          : {}),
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
