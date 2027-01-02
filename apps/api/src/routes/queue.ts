import {
  EnqueueFilterSchema,
  ShotReviewStatusSchema,
} from "@storyloom/shared";
import { eq, desc } from "drizzle-orm";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { AppDb } from "../db";
import { assets, generations, shots } from "../db/schema";
import { toAssetDto } from "../lib/assets";
import { setDataEventHint, type DataEventBus } from "../lib/events";
import {
  purgeDiscardedGenerations,
  updateGenerationReview,
} from "../lib/generations";
import { parseJson } from "../lib/ids";
import { enqueueShots, SchedulerError, type Scheduler } from "../queue";

const enqueueSchema = z
  .object({
    shotIds: z.array(z.string().min(1)).optional(),
    episodeId: z.string().min(1).optional(),
    sceneId: z.string().min(1).optional(),
    filter: EnqueueFilterSchema.optional(),
    statuses: z.array(ShotReviewStatusSchema).optional(),
    note: z.string().optional(),
  })
  .refine(
    (v) => v.shotIds?.length || v.episodeId || v.sceneId,
    "需要 shotIds、sceneId 或 episodeId"
  );

const SAFE_GPU_RE = /^[a-zA-Z0-9][a-zA-Z0-9,._-]{0,63}$/;
const SAFE_SESSION_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

const startSchema = z.object({
  budget: z.number().positive().max(10000).optional(),
  gpu: z.string().regex(SAFE_GPU_RE, "Invalid GPU spec").optional(),
});

const createSessionSchema = z.object({
  gpu: z.string().regex(SAFE_GPU_RE, "Invalid GPU spec").optional(),
  budget: z.number().positive().max(10000).nullable().optional(),
  idleTimeoutMin: z.number().positive().max(1440).optional(),
  autoStopWhenDone: z.boolean().optional(),
});

const watchStartSchema = z.object({
  budget: z.number().positive().max(10000).nullable().optional(),
  idleTimeoutMin: z.number().positive().max(1440).optional(),
  autoStopWhenDone: z.boolean().optional(),
});

const extendSessionSchema = z.object({
  minutes: z.number().positive().max(1440).optional(),
});

const autoStopSchema = z.object({
  enabled: z.boolean(),
});

const addBudgetSchema = z.object({ add: z.number().positive().max(1000) });

const reorderSchema = z.object({ taskIds: z.array(z.string().min(1)).min(1) });

export function createQueueRoutes(db: AppDb, scheduler: Scheduler) {
  const app = new Hono();

  app.get("/", async (c) => c.json(await scheduler.snapshot()));

  app.post("/sync", async (c) => {
    try {
      return c.json(await scheduler.syncColab());
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.post("/balance", async (c) => {
    try {
      return c.json(await scheduler.syncColab());
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.post("/watch/start", async (c) => {
    const parsed = watchStartSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    try {
      return c.json({ watch: await scheduler.startWatch(parsed.data) }, 202);
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.post("/watch/stop", (c) => {
    scheduler.stopWatch();
    return c.json({ ok: true }, 200);
  });

  app.post("/session", async (c) => {
    const parsed = createSessionSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    try {
      return c.json(await scheduler.createSession(parsed.data), 202);
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.post("/session/stop", async (c) => {
    try {
      await scheduler.stopSession();
      return c.json({ ok: true }, 200);
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.post("/session/extend", async (c) => {
    const parsed = extendSessionSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    try {
      const result = scheduler.extendIdle(parsed.data.minutes);
      return c.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.post("/session/auto-stop", async (c) => {
    const parsed = autoStopSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    return c.json({
      ok: true,
      autoStopWhenDone: await scheduler.setAutoStopWhenDone(parsed.data.enabled),
    });
  });

  app.post("/session/budget", async (c) => {
    const parsed = addBudgetSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    try {
      return c.json({ budget: await scheduler.addBudget(parsed.data.add) });
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.post("/sessions/:name/stop", async (c) => {
    const name = c.req.param("name");
    if (!SAFE_SESSION_NAME_RE.test(name)) {
      return c.json({ error: "Invalid session name" }, 400);
    }
    try {
      await scheduler.stopExternalSession(name);
      return c.json({ ok: true });
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.post("/enqueue", async (c) => {
    const parsed = enqueueSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    const result = await enqueueShots(db, parsed.data);
    scheduler.onTasksEnqueued();
    return c.json(result);
  });

  app.post("/start", async (c) => {
    const parsed = startSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    try {
      return c.json(await scheduler.start(parsed.data), 202);
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.post("/stop", (c) => {
    try {
      scheduler.stop();
      return c.json({ ok: true }, 202);
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.delete("/tasks/:id", async (c) => {
    const ok = await scheduler.cancelQueued(c.req.param("id"));
    return ok
      ? c.json({ ok: true })
      : c.json({ error: "只能移除排队中或等待中的任务（正在渲染的不行）" }, 409);
  });

  app.post("/tasks/reorder", async (c) => {
    const parsed = reorderSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    await scheduler.reorderTasks(parsed.data.taskIds);
    return c.json({ ok: true });
  });

  app.post("/tasks/:id/retry", async (c) => {
    try {
      return c.json(await scheduler.retryTask(c.req.param("id")));
    } catch (err) {
      if (err instanceof SchedulerError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.post("/tasks/clear-finished", async (c) =>
    c.json({ ok: true, cleared: await scheduler.clearFinished() })
  );

  return app;
}

const MAX_SSE_CLIENTS = 64;

export function createEventsRoutes(
  scheduler: Scheduler,
  dataEvents?: DataEventBus
) {
  const app = new Hono();
  let activeClients = 0;

  app.get("/", (c) => {
    if (activeClients >= MAX_SSE_CLIENTS) {
      return c.json({ error: "Too many active SSE connections" }, 503);
    }
    return streamSSE(c, async (stream) => {
      activeClients += 1;
      let unsubscribeQueue = () => {};
      let unsubscribeData = () => {};
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unsubscribeQueue();
        unsubscribeData();
        activeClients = Math.max(0, activeClients - 1);
      };

      try {
        const send = (data: unknown) =>
          stream.writeSSE({ data: JSON.stringify(data) }).catch(() => {});
        await send(await scheduler.snapshot());
        if (stream.aborted) return;

        unsubscribeQueue = scheduler.subscribe((s) => void send(s));
        unsubscribeData = dataEvents
          ? dataEvents.subscribe((event) => {
              void stream
                .writeSSE({
                  event: "data_changed",
                  data: JSON.stringify(event),
                })
                .catch(() => {});
            })
          : () => {};
        stream.onAbort(cleanup);
        while (!stream.aborted) {
          await stream.sleep(15_000);
          if (stream.aborted) break;
          await stream.writeSSE({ event: "ping", data: "" }).catch(() => {});
        }
      } finally {
        cleanup();
      }
    });
  });
  return app;
}

/** GET /api/generations?episodeId= — every version of every shot in an episode. */
export function createGenerationsRoutes(db: AppDb, scheduler?: Scheduler) {
  const app = new Hono();

  const updateGenerationSchema = z.object({
    note: z.string().optional(),
    discarded: z.boolean().optional(),
  });

  const purgeDiscardedSchema = z.object({
    episodeId: z.string().min(1).optional(),
    shotId: z.string().min(1).optional(),
  });

  app.get("/", async (c) => {
    const episodeId = c.req.query("episodeId");
    if (!episodeId) return c.json({ error: "Query parameter 'episodeId' is required" }, 400);
    const rows = await db
      .select({ generation: generations, asset: assets })
      .from(generations)
      .innerJoin(shots, eq(generations.shotId, shots.id))
      .leftJoin(assets, eq(generations.assetId, assets.id))
      .where(eq(shots.episodeId, episodeId))
      .orderBy(desc(generations.createdAt));
    return c.json(
      rows.map(({ generation, asset }) => {
        const params = parseJson<{
          mode?: string;
          seed?: number;
          width?: number;
          height?: number;
          length?: number;
          fps?: number;
        }>(generation.paramsSnapshotJson, {});
        return {
          id: generation.id,
          shotId: generation.shotId,
          status: generation.status,
          error: generation.error,
          assetId: generation.assetId,
          assetUrl: asset ? toAssetDto(asset).url : null,
          mode: params.mode ?? "",
          seed: params.seed ?? 0,
          width: typeof params.width === "number" ? params.width : null,
          height: typeof params.height === "number" ? params.height : null,
          length: typeof params.length === "number" ? params.length : null,
          fps: typeof params.fps === "number" ? params.fps : null,
          note: generation.note ?? "",
          discardedAt: generation.discardedAt ?? null,
          completedAt: generation.completedAt ?? null,
          assetSize: asset?.size ?? null,
          createdAt: generation.createdAt,
        };
      })
    );
  });

  app.post("/purge-discarded", async (c) => {
    const parsed = purgeDiscardedSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    const result = await purgeDiscardedGenerations(db, parsed.data);
    if (parsed.data.episodeId) {
      setDataEventHint(c, { episodeId: parsed.data.episodeId });
    } else if (parsed.data.shotId) {
      const shot = await db.query.shots.findFirst({
        where: eq(shots.id, parsed.data.shotId),
      });
      if (shot) {
        setDataEventHint(c, { episodeId: shot.episodeId, shotId: shot.id });
      }
    }
    scheduler?.notify();
    return c.json({ ok: true, ...result });
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const parsed = updateGenerationSchema.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    const outcome = await updateGenerationReview(db, id, parsed.data);
    if (outcome.status === "not_found") {
      return c.json({ error: "生成记录不存在" }, 404);
    }
    if (outcome.status === "rendering") {
      return c.json({ error: "该版本正在渲染中，无法作废" }, 409);
    }
    const shot = await db.query.shots.findFirst({
      where: eq(shots.id, outcome.generation.shotId),
    });
    if (shot) {
      setDataEventHint(c, { episodeId: shot.episodeId, shotId: shot.id });
    }
    scheduler?.notify();
    return c.json({
      id: outcome.generation.id,
      shotId: outcome.generation.shotId,
      status: outcome.generation.status,
      note: outcome.generation.note ?? "",
      discardedAt: outcome.generation.discardedAt ?? null,
      completedAt: outcome.generation.completedAt ?? null,
    });
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existingGen = await db.query.generations.findFirst({
      where: eq(generations.id, id),
    });
    const existingShot = existingGen
      ? await db.query.shots.findFirst({
          where: eq(shots.id, existingGen.shotId),
        })
      : null;
    if (scheduler) {
      const outcome = await scheduler.deleteGeneration(id);
      if (outcome === "not_found") return c.json({ error: "生成记录不存在" }, 404);
      if (outcome === "rendering") {
        return c.json({ error: "该版本正在渲染中，无法删除" }, 409);
      }
      if (existingShot) {
        setDataEventHint(c, {
          episodeId: existingShot.episodeId,
          shotId: existingShot.id,
        });
      }
      return c.json({ ok: true });
    }
    if (!existingGen) return c.json({ error: "生成记录不存在" }, 404);
    await db.delete(generations).where(eq(generations.id, id));
    if (existingShot) {
      setDataEventHint(c, {
        episodeId: existingShot.episodeId,
        shotId: existingShot.id,
      });
    }
    return c.json({ ok: true });
  });

  return app;
}
