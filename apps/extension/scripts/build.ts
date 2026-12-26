import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, watch } from "node:fs";
import { resolve } from "node:path";

const rootDir = resolve(import.meta.dir, "..");
const repoRoot = resolve(rootDir, "../..");
const srcDir = resolve(rootDir, "src");
const publicDir = resolve(rootDir, "public");
const distDir = resolve(rootDir, "dist");

function resolveDefaultApiUrl(): string {
  const envFromProcess =
    process.env.STORYLOOM_API_URL?.trim() ||
    (process.env.STORYLOOM_API_PORT?.trim()
      ? `http://127.0.0.1:${process.env.STORYLOOM_API_PORT.trim()}`
      : "");
  if (envFromProcess) return envFromProcess.replace(/\/+$/, "");

  let port = "17321";
  for (const file of [resolve(repoRoot, ".env"), resolve(repoRoot, ".env.local")]) {
    if (!existsSync(file)) continue;
    for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key === "STORYLOOM_API_PORT" && val) {
        port = val;
      }
    }
  }
  return `http://127.0.0.1:${port}`;
}

async function buildOnce(): Promise<boolean> {
  const startedAt = performance.now();
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  cpSync(publicDir, distDir, { recursive: true });

  const defaultApiUrl = resolveDefaultApiUrl();

  const entries = [
    { entry: resolve(srcDir, "background.ts"), name: "background.js" },
    { entry: resolve(srcDir, "content.ts"), name: "content.js" },
    { entry: resolve(srcDir, "popup.ts"), name: "popup.js" },
  ];

  for (const { entry, name } of entries) {
    const result = await Bun.build({
      entrypoints: [entry],
      outdir: distDir,
      naming: name,
      target: "browser",
      format: "iife",
      minify: false,
      sourcemap: "inline",
      define: {
        __STORYLOOM_DEFAULT_API_URL__: JSON.stringify(defaultApiUrl),
      },
    });

    if (!result.success) {
      console.error(`[extension] Failed to build ${name}:`);
      for (const log of result.logs) {
        console.error(log);
      }
      return false;
    }
  }

  const elapsedMs = Math.round(performance.now() - startedAt);
  const stamp = new Date().toLocaleTimeString();
  console.log(`[extension] Built dist/ in ${elapsedMs}ms (${stamp})`);
  return true;
}

const isWatch = process.argv.includes("--watch");
const initialOk = await buildOnce();

if (!isWatch) {
  process.exit(initialOk ? 0 : 1);
}

console.log("[extension] Watching src/ and public/ for changes...");

let timer: ReturnType<typeof setTimeout> | null = null;
const scheduleRebuild = () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    void buildOnce();
  }, 120);
};

watch(srcDir, { recursive: true }, scheduleRebuild);
watch(publicDir, { recursive: true }, scheduleRebuild);
