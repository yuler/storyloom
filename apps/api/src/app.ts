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

const LOCAL_HOST_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const LOCAL_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const EXTENSION_ORIGIN_RE =
  /^(?:chrome-extension:\/\/([a-z]{32}|[a-z]+)|moz-extension:\/\/([0-9a-f-]+))$/i;

function getAllowedExtensionIds(): Set<string> | null {
  const raw = process.env.STORYLOOM_ALLOWED_EXTENSION_IDS?.trim();
  if (!raw) return null;
  const ids = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return ids.length > 0 ? new Set(ids) : null;
}

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  if (LOCAL_ORIGIN_RE.test(origin)) return true;
  const extMatch = EXTENSION_ORIGIN_RE.exec(origin);
  if (!extMatch) return false;
  const allowedIds = getAllowedExtensionIds();
  if (!allowedIds) return true;
  const extId = (extMatch[1] ?? extMatch[2] ?? "").toLowerCase();
  return allowedIds.has(extId);
}

const DISALLOWED_SIMPLE_CONTENT_TYPES = [
  "text/plain",
  "application/x-www-form-urlencoded",
];

export function createApp(db: AppDb, options?: AppOptions) {
  const app = new Hono();
  const scheduler = options?.scheduler ?? createScheduler(db);
  const dataEvents = createDataEventBus();
  setTextModelUsageRecorder(createDbTextModelUsageRecorder(db));

  app.use(
    "/api/*",
    cors({
      origin: (origin) => (isAllowedOrigin(origin) ? origin : ""),
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "X-Storyloom-Client-Id"],
    })
  );

  app.use("/api/*", async (c, next) => {
    const startedAt = performance.now();
    const host = c.req.header("host");
    if (host && !LOCAL_HOST_RE.test(host)) {
      return c.json({ error: "Forbidden host" }, 403);
    }

    const origin = c.req.header("origin");
    const secFetchSite = c.req.header("sec-fetch-site")?.toLowerCase();

    if (MUTATION_METHODS.has(c.req.method)) {
      if (origin && !isAllowedOrigin(origin)) {
        return c.json({ error: "Forbidden origin" }, 403);
      }
      if (secFetchSite === "cross-site" && !isAllowedOrigin(origin)) {
        return c.json({ error: "Forbidden cross-site request" }, 403);
      }
      const contentType = (c.req.header("content-type") ?? "")
        .toLowerCase()
        .split(";")[0]
        .trim();
      if (DISALLOWED_SIMPLE_CONTENT_TYPES.includes(contentType)) {
        return c.json({ error: "Unsupported Content-Type" }, 415);
      }
    }

    if (
      c.req.header("Access-Control-Request-Private-Network") === "true" &&
      isAllowedOrigin(origin)
    ) {
      c.header("Access-Control-Allow-Private-Network", "true");
    }
    await next();
    if (options?.logRequests) {
      const ms = Math.round(performance.now() - startedAt);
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
  app.route(
    "/api/storage",
    createStorageRoutes(db, (generationId) =>
      scheduler.isGenerationActive(generationId)
    )
  );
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
    if (err instanceof SyntaxError) {
      return c.json({ error: "Invalid JSON request body" }, 400);
    }
    console.error(formatLogPrefix("storyloom-api"), err);
    return c.json({ error: "Internal server error" }, 500);
  });

  return app;
}
