import { Hono } from "hono";
import { cors } from "hono/cors";
import { getTextModelConfig } from "./config";
import type { AppDb } from "./db";
import {
  createDataEventBus,
  getDataEventHint,
  resolveMutationResources,
} from "./lib/events";
import { formatLogPrefix } from "./lib/log";
import {
  createDbTextModelUsageRecorder,
  setTextModelUsageRecorder,
} from "./lib/textModelUsage";
import { createAssetsRoutes } from "./routes/assets";
import { createCharactersRoutes } from "./routes/characters";
import { createEpisodesRoutes } from "./routes/episodes";
import { createProjectAssetsRoutes } from "./routes/projectAssets";
import { createProjectsRoutes } from "./routes/projects";
import { createScenesRoutes } from "./routes/scenes";
import {
  createEventsRoutes,
  createGenerationsRoutes,
  createQueueRoutes,
} from "./routes/queue";
import { createShotsRoutes } from "./routes/shots";
import {
  createStorageRoutes,
  getStorageStatusSnapshot,
} from "./routes/storage";
import { createUsageRoutes } from "./routes/usage";
import { createScheduler, type Scheduler } from "./queue";

export interface AppOptions {
  fetchImpl?: typeof fetch;
  scheduler?: Scheduler;
  logRequests?: boolean;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const ALLOWED_ORIGIN_RE =
  /^(?:chrome-extension:\/\/[a-z]+|moz-extension:\/\/[0-9a-f-]+|https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?)$/i;

export function createApp(db: AppDb, options?: AppOptions) {
  const app = new Hono();
  const scheduler = options?.scheduler ?? createScheduler(db);
  const dataEvents = createDataEventBus();
  setTextModelUsageRecorder(createDbTextModelUsageRecorder(db));

  app.use(
    "/api/*",
    cors({
      origin: (origin) => (ALLOWED_ORIGIN_RE.test(origin) ? origin : ""),
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "X-Storyloom-Client-Id"],
    })
  );

  app.use("/api/*", async (c, next) => {
    const startedAt = performance.now();
    if (c.req.header("Access-Control-Request-Private-Network") === "true") {
      c.header("Access-Control-Allow-Private-Network", "true");
    }
    await next();
    if (options?.logRequests) {
      const ms = Math.round(performance.now() - startedAt);
      const origin = c.req.header("origin");
      const originSuffix = origin ? ` origin=${origin}` : "";
      console.log(
        `${formatLogPrefix("storyloom-api")} ${c.req.method} ${c.req.path} -> ${c.res.status} (${ms}ms)${originSuffix}`
      );
    }
    if (MUTATION_METHODS.has(c.req.method) && c.res.status < 400) {
      const changed = resolveMutationResources(c.req.path);
      if (changed) {
        const hint = getDataEventHint(c);
        const clientId = c.req.header("x-storyloom-client-id") || undefined;
        dataEvents.emit({
          ...changed,
          ...hint,
          resources: hint?.resources ?? changed.resources,
          ...(clientId ? { clientId } : {}),
        });
      }
    }
  });

  app.get("/api/health", (c) => {
    const textModel = getTextModelConfig();
    return c.json({
      ok: true,
      textModelConfigured: Boolean(textModel.apiKey),
      textModelProvider: textModel.provider,
      textModel: textModel.model,
      storage: getStorageStatusSnapshot(),
    });
  });
  app.route("/api/storage", createStorageRoutes(db));
  app.route("/api/assets", createAssetsRoutes(db));
  app.route("/api/characters", createCharactersRoutes(db, options?.fetchImpl));
  app.route("/api/projects", createProjectsRoutes(db));
  app.route("/api/project-assets", createProjectAssetsRoutes(db));
  app.route("/api/episodes", createEpisodesRoutes(db, options?.fetchImpl));
  app.route("/api/scenes", createScenesRoutes(db, options?.fetchImpl));
  app.route("/api/shots", createShotsRoutes(db, options?.fetchImpl));
  app.route("/api/queue", createQueueRoutes(db, scheduler));
  app.route("/api/events", createEventsRoutes(scheduler, dataEvents));
  app.route("/api/generations", createGenerationsRoutes(db, scheduler));
  app.route("/api/usage", createUsageRoutes(db));

  app.onError((err, c) => {
    console.error(formatLogPrefix("storyloom-api"), err);
    return c.json({ error: err.message || "Internal server error" }, 500);
  });

  return app;
}
