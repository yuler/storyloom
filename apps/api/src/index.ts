import { getApiPort, getStoryloomHome, loadEnvFiles } from "./config";
import { createApp } from "./app";
import { createDb } from "./db";
import { formatLogPrefix } from "./lib/log";
import { createScheduler } from "./queue";

loadEnvFiles();

const port = getApiPort();
const hostname = "127.0.0.1";

const { db } = createDb();
const scheduler = createScheduler(db);
await scheduler.recover();
void scheduler.syncColab().catch((err) => {
  console.warn(
    `${formatLogPrefix("storyloom-api")} initial colab sync failed: ${(err as Error).message}`
  );
});
const app = createApp(db, { scheduler, logRequests: true });

console.log(
  `${formatLogPrefix("storyloom-api")} listening on http://${hostname}:${port} (home: ${getStoryloomHome()})`
);

Bun.serve({
  hostname,
  port,
  fetch: app.fetch,
  // SSE connections stay open; the events route pings every 15s.
  idleTimeout: 60,
});
