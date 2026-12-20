import { getStoryloomHome, loadEnvFiles } from "./config";
import { createApp } from "./app";
import { createDb } from "./db";

loadEnvFiles();

const port = Number(process.env.PORT || 3001);
const hostname = "127.0.0.1";

const { db } = createDb();
const app = createApp(db);

console.log(
  `[storyloom-api] listening on http://${hostname}:${port} (home: ${getStoryloomHome()})`
);

Bun.serve({
  hostname,
  port,
  fetch: app.fetch,
});
