import { Hono } from "hono";
import { getDeepSeekConfig } from "./config";
import type { AppDb } from "./db";
import { createDataEventBus, resolveMutationResources } from "./lib/events";
import { createAssetsRoutes } from "./routes/assets";
import { createCharactersRoutes } from "./routes/characters";
import { createEpisodesRoutes } from "./routes/episodes";
import { createProjectsRoutes } from "./routes/projects";
import {
  createEventsRoutes,
  createGenerationsRoutes,
  createQueueRoutes,
} from "./routes/queue";
import { createShotsRoutes } from "./routes/shots";
import { createScheduler, type Scheduler } from "./queue";

export interface AppOptions {
  fetchImpl?: typeof fetch;
  scheduler?: Scheduler;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function createApp(db: AppDb, options?: AppOptions) {
  const app = new Hono();
  const scheduler = options?.scheduler ?? createScheduler(db);
  const dataEvents = createDataEventBus();

  app.use("/api/*", async (c, next) => {
    await next();
    if (MUTATION_METHODS.has(c.req.method) && c.res.status < 400) {
      const changed = resolveMutationResources(c.req.path);
      if (changed) {
        dataEvents.emit(changed);
      }
    }
  });

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      deepseekConfigured: Boolean(getDeepSeekConfig().apiKey),
    })
  );
  app.route("/api/assets", createAssetsRoutes(db));
  app.route("/api/characters", createCharactersRoutes(db, options?.fetchImpl));
  app.route("/api/projects", createProjectsRoutes(db));
  app.route("/api/episodes", createEpisodesRoutes(db, options?.fetchImpl));
  app.route("/api/shots", createShotsRoutes(db));
  app.route("/api/queue", createQueueRoutes(db, scheduler));
  app.route("/api/events", createEventsRoutes(scheduler, dataEvents));
  app.route("/api/generations", createGenerationsRoutes(db, scheduler));

  app.onError((err, c) => {
    console.error("[storyloom-api]", err);
    return c.json({ error: err.message || "Internal server error" }, 500);
  });

  return app;
}
