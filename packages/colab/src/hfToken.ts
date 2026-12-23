import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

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

function tokenFromEnv(env: NodeJS.ProcessEnv): string | undefined {
  return env.HF_TOKEN?.trim() || env.HUGGING_FACE_HUB_TOKEN?.trim() || undefined;
}

/** Read HF_TOKEN from process env, then repo `.env` / `.env.local`. */
export function getHfToken(
  repoRoot = REPO_ROOT,
  env: NodeJS.ProcessEnv = process.env
): string | undefined {
  const fromProcess = tokenFromEnv(env);
  if (fromProcess) return fromProcess;

  const merged: Record<string, string> = {};
  for (const file of [".env", ".env.local"]) {
    const full = path.join(repoRoot, file);
    if (!existsSync(full)) continue;
    Object.assign(merged, parseEnvContent(readFileSync(full, "utf8")));
  }
  return merged.HF_TOKEN?.trim() || merged.HUGGING_FACE_HUB_TOKEN?.trim() || undefined;
}
