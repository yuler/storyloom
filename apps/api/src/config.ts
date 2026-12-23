import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

let envLoaded = false;

function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function loadEnvFiles(): void {
  if (envLoaded) return;
  envLoaded = true;

  const apiDir = path.resolve(import.meta.dir, "..");
  const repoRoot = path.resolve(apiDir, "../..");
  // Later files override earlier ones, but existing process.env always wins.
  const candidates = [
    path.join(repoRoot, ".env"),
    path.join(repoRoot, ".env.local"),
    path.join(apiDir, ".env"),
    path.join(apiDir, ".env.local"),
  ];

  const merged: Record<string, string> = {};
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    Object.assign(merged, parseEnvContent(readFileSync(file, "utf8")));
  }

  for (const [key, value] of Object.entries(merged)) {
    if (process.env[key] === undefined && value !== "") {
      process.env[key] = value;
    }
  }
}

export const DEFAULT_API_PORT = 17321;

export function getApiPort(): number {
  loadEnvFiles();
  const raw =
    process.env.STORYLOOM_API_PORT?.trim() || process.env.PORT?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
    ? parsed
    : DEFAULT_API_PORT;
}

export interface DeepSeekConfig {
  apiKey: string | undefined;
  baseUrl: string;
  model: string;
}

export function getDeepSeekConfig(): DeepSeekConfig {
  loadEnvFiles();
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim() || undefined;
  const baseUrl = (
    process.env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com"
  ).replace(/\/+$/, "");
  const model = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat";
  return { apiKey, baseUrl, model };
}

export function getStoryloomHome(): string {
  return (
    process.env.STORYLOOM_HOME ||
    path.resolve(import.meta.dir, "../../../storage")
  );
}

export function getDbPath(): string {
  return path.join(getStoryloomHome(), "db.sqlite");
}

export function getAssetsDir(): string {
  return path.join(getStoryloomHome(), "assets");
}

/** Scratch space for in-flight Colab runs (git-ignored). */
export function getRunsDir(): string {
  return path.join(getStoryloomHome(), ".tmp", "runs");
}

export function ensureDataDirs(): void {
  mkdirSync(getStoryloomHome(), { recursive: true });
  mkdirSync(getAssetsDir(), { recursive: true });
}
