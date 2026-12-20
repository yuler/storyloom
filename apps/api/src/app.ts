import { Hono } from "hono";
import { getDeepSeekConfig } from "./config";
import type { AppDb } from "./db";
import { createAssetsRoutes } from "./routes/assets";
import { createCharactersRoutes } from "./routes/characters";
import { createEpisodesRoutes } from "./routes/episodes";
import { createProjectsRoutes } from "./routes/projects";
import { createShotsRoutes } from "./routes/shots";

export interface AppOptions {
  fetchImpl?: typeof fetch;
}

export function createApp(db: AppDb, options?: AppOptions) {
  const app = new Hono();

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      deepseekConfigured: Boolean(getDeepSeekConfig().apiKey),
    })
  );
  app.route("/api/assets", createAssetsRoutes(db));
  app.route("/api/characters", createCharactersRoutes(db, options?.fetchImpl));
  app.route("/api/projects", createProjectsRoutes(db));
  app.route("/api/episodes", createEpisodesRoutes(db));
  app.route("/api/shots", createShotsRoutes(db));

  app.onError((err, c) => {
    console.error("[storyloom-api]", err);
    return c.json({ error: err.message || "Internal server error" }, 500);
  });

  return app;
}
