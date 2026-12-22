import { cpSync, mkdirSync, rmSync, watch } from "node:fs";
import { resolve } from "node:path";

const rootDir = resolve(import.meta.dir, "..");
const srcDir = resolve(rootDir, "src");
const publicDir = resolve(rootDir, "public");
const distDir = resolve(rootDir, "dist");

async function buildOnce(): Promise<boolean> {
  const startedAt = performance.now();
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  cpSync(publicDir, distDir, { recursive: true });

  const entries = [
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
