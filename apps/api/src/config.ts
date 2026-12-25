import { existsSync, mkdirSync, readFileSync } from "node:fs";
import os from "node:os";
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
  if (envLoaded || process.env.NODE_ENV === "test") return;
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

export type TextModelProvider = "deepseek" | "google";

export interface TextModelConfig {
  provider: TextModelProvider;
  apiKey: string | undefined;
  apiKeyEnvName: string;
  baseUrl: string;
  model: string;
}

export function getTextModelConfig(): TextModelConfig {
  loadEnvFiles();
  const rawProvider = process.env.TEXT_MODEL_PROVIDER?.trim().toLowerCase();
  const provider: TextModelProvider =
    rawProvider === "google" || rawProvider === "gemini"
      ? "google"
      : "deepseek";

  if (provider === "google") {
    const apiKey =
      process.env.GEMINI_API_KEY?.trim() ||
      process.env.GOOGLE_API_KEY?.trim() ||
      undefined;
    const baseUrl = (
      process.env.GEMINI_BASE_URL?.trim() ||
      process.env.GOOGLE_BASE_URL?.trim() ||
      "https://generativelanguage.googleapis.com"
    ).replace(/\/+$/, "");
    const model =
      process.env.GEMINI_MODEL?.trim() ||
      process.env.GOOGLE_MODEL?.trim() ||
      "gemini-3-flash-preview";
    return {
      provider,
      apiKey,
      apiKeyEnvName: "GEMINI_API_KEY",
      baseUrl,
      model,
    };
  }

  const apiKey = process.env.DEEPSEEK_API_KEY?.trim() || undefined;
  const baseUrl = (
    process.env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com"
  ).replace(/\/+$/, "");
  const model = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat";
  return {
    provider,
    apiKey,
    apiKeyEnvName: "DEEPSEEK_API_KEY",
    baseUrl,
    model,
  };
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

/** Local on-demand cache for cloud assets (git-ignored). */
export function getAssetCacheDir(): string {
  return path.join(getStoryloomHome(), ".tmp", "cache");
}

export function getMachineId(): string {
  loadEnvFiles();
  return process.env.STORYLOOM_MACHINE_ID?.trim() || os.hostname() || "local";
}

export type DatabaseConfig =
  | { driver: "local"; dbPath: string }
  | { driver: "turso"; url: string; authToken?: string };

export function getDatabaseConfig(dbPathOverride?: string): DatabaseConfig {
  if (dbPathOverride) {
    return { driver: "local", dbPath: dbPathOverride };
  }
  loadEnvFiles();
  const url = process.env.TURSO_DATABASE_URL?.trim() || "";
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;

  if (!url && authToken) {
    throw new Error(
      "TURSO_AUTH_TOKEN is set without TURSO_DATABASE_URL. Set TURSO_DATABASE_URL or unset TURSO_AUTH_TOKEN to use local SQLite."
    );
  }
  if (url) {
    if (!/^(?:libsql|https?|wss?):\/\//i.test(url)) {
      throw new Error(
        `Invalid TURSO_DATABASE_URL "${url}": expected libsql://, https://, or http:// URL.`
      );
    }
    return { driver: "turso", url, authToken };
  }
  return { driver: "local", dbPath: getDbPath() };
}

export type StorageProvider = "local" | "s3";

export interface S3AssetStorageConfig {
  driver: "s3";
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  prefix: string;
  publicUrl?: string;
  cacheDir: string;
  cacheMaxBytes: number;
}

export type AssetStorageConfig =
  | { driver: "local"; assetsDir: string }
  | S3AssetStorageConfig;

function normalizeS3Prefix(raw: string | undefined): string {
  if (!raw) return "";
  const cleaned = raw.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  return cleaned ? `${cleaned}/` : "";
}

/**
 * Parse S3/R2 credentials directly from environment, independent of
 * STORAGE_PROVIDER. Used by storage push/pull sync (which always targets S3)
 * and by getAssetStorageConfig() when STORAGE_PROVIDER=s3.
 */
export function getS3AssetStorageConfig(): S3AssetStorageConfig | null {
  loadEnvFiles();
  const endpoint = process.env.S3_ENDPOINT?.trim() || "";
  const bucket = process.env.S3_BUCKET?.trim() || "";
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() || "";

  const anyConfigured = Boolean(
    endpoint || bucket || accessKeyId || secretAccessKey
  );
  if (!anyConfigured) {
    return null;
  }

  const missing: string[] = [];
  if (!endpoint) missing.push("S3_ENDPOINT");
  if (!bucket) missing.push("S3_BUCKET");
  if (!accessKeyId) missing.push("S3_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("S3_SECRET_ACCESS_KEY");
  if (missing.length > 0) {
    throw new Error(
      `Incomplete S3 storage configuration: missing ${missing.join(", ")}.`
    );
  }

  const region = process.env.S3_REGION?.trim() || "auto";
  const prefix = normalizeS3Prefix(process.env.S3_PREFIX);
  const publicUrl =
    process.env.S3_PUBLIC_URL?.trim().replace(/\/+$/, "") || undefined;
  const rawCacheMb = Number(process.env.S3_CACHE_MAX_MB?.trim() || "2048");
  const cacheMaxMb =
    Number.isFinite(rawCacheMb) && rawCacheMb > 0 ? rawCacheMb : 2048;

  return {
    driver: "s3",
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region,
    prefix,
    publicUrl,
    cacheDir: getAssetCacheDir(),
    cacheMaxBytes: Math.round(cacheMaxMb * 1024 * 1024),
  };
}

export function getAssetStorageConfig(): AssetStorageConfig {
  loadEnvFiles();
  const rawProvider = process.env.STORAGE_PROVIDER?.trim().toLowerCase() || "";
  if (rawProvider !== "" && rawProvider !== "local" && rawProvider !== "s3") {
    throw new Error(
      `Invalid STORAGE_PROVIDER "${process.env.STORAGE_PROVIDER}": expected "local" or "s3".`
    );
  }
  const provider: StorageProvider = rawProvider === "s3" ? "s3" : "local";
  if (provider === "local") {
    return { driver: "local", assetsDir: getAssetsDir() };
  }

  const s3Cfg = getS3AssetStorageConfig();
  if (!s3Cfg) {
    throw new Error(
      "STORAGE_PROVIDER=s3 requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY."
    );
  }
  return s3Cfg;
}

export function ensureDataDirs(): void {
  mkdirSync(getStoryloomHome(), { recursive: true });
  mkdirSync(getAssetsDir(), { recursive: true });
}
