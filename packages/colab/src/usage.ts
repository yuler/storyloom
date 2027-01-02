import { ColabAuthError, type ColabSessionInfo, type ColabUsage } from "./types";

function extract(text: string, pattern: RegExp): number | null {
  const m = text.match(pattern);
  if (!m) return null;
  const cleaned = m[1].replace(/,/g, "");
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? val : null;
}

/** Parse the text printed by `colab usage`. */
export function parseUsage(text: string): ColabUsage {
  return {
    balance: extract(text, /balance:\s*(-?[\d,]+(?:\.\d+)?)/i),
    ratePerHour: extract(text, /rate:\s*(-?[\d,]+(?:\.\d+)?)/i),
    activeAssignments: Math.round(extract(text, /assignments:\s*(\d+)/i) ?? 0),
    raw: text.trim(),
  };
}

/** Parse the active Google account email printed by `colab whoami`. */
export function parseWhoami(text: string): string | null {
  const m = text.match(/^\s*Email:\s*(\S+)/im);
  if (!m) return null;
  const email = m[1].trim();
  if (!email || email.startsWith("<")) return null;
  return email;
}

const AUTH_ERROR_RE =
  /authorize colab-cli|authorization code|failed to fetch compute-unit|EOF when reading a line/i;

export function isAuthPromptText(text: string): boolean {
  return AUTH_ERROR_RE.test(text);
}

/** `colab usage` / `colab sessions` may print an OAuth prompt when token expired; catch that. */
export function assertUsageAuthorized(text: string): void {
  if (isAuthPromptText(text)) {
    throw new ColabAuthError();
  }
}

const SESSION_LINE_RE =
  /^\[([^\]]+)\]\s+(\S+)\s+\|\s+Hardware:\s*([^|]+?)\s+\|\s+Shape:\s*([^|]+?)\s+\|\s+Variant:\s*([^|]+?)(?:\s+\|\s+Status:\s*(.+))?$/;

/** Parse lines printed by `colab sessions`. */
export function parseSessions(text: string): ColabSessionInfo[] {
  assertUsageAuthorized(text);
  const results: ColabSessionInfo[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(SESSION_LINE_RE);
    if (!match) continue;
    const [, name, endpoint, gpu, shape, variant, statusRaw] = match;
    const status = statusRaw?.trim().toLowerCase();
    if (status && /(?:terminat|stopp|delet|dead|fail)/i.test(status)) {
      continue;
    }
    results.push({
      name: name.trim(),
      endpoint: endpoint.trim(),
      gpu: gpu.trim(),
      shape: shape.trim(),
      variant: variant.trim(),
      stoppable: name.trim() !== "?",
    });
  }
  return results;
}

function sameGpu(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

/**
 * After `colab new` fails or is interrupted, the backend may still have assigned
 * a runtime. Prefer the named session; otherwise adopt an anonymous `[?]` GPU
 * assignment for the requested accelerator.
 */
export function pickRecoveredSession(
  live: ColabSessionInfo[],
  session: string,
  gpu: string,
  beforeEndpoints?: ReadonlySet<string>
): ColabSessionInfo | undefined {
  return (
    live.find((s) => s.name === session) ??
    live.find(
      (s) =>
        (!s.stoppable || s.name === "?") &&
        sameGpu(s.gpu, gpu) &&
        (!beforeEndpoints || !beforeEndpoints.has(s.endpoint))
    )
  );
}
