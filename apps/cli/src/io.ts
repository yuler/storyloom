import { readFile } from "node:fs/promises";
import { CliError, type CliRuntime } from "./client";

export function shouldOutputJson(rt: CliRuntime): boolean {
  return rt.forceJson || !rt.isTTY;
}

export function emitResult(
  rt: CliRuntime,
  data: unknown,
  formatHuman?: (data: unknown) => string
): void {
  if (shouldOutputJson(rt) || !formatHuman) {
    rt.writeOut(`${JSON.stringify(data, null, 2)}\n`);
    return;
  }
  rt.writeOut(`${formatHuman(data)}\n`);
}

export function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length))
  );
  const pad = (cols: string[]) =>
    cols.map((c, i) => (c ?? "").padEnd(widths[i])).join("  ");
  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  return [pad(headers), sep, ...rows.map(pad)].join("\n");
}

/**
 * Read text from either a file path (`--file <path>`) or stdin (`--file -` or piped stdin).
 */
export async function readTextInput(
  rt: CliRuntime,
  source?: string
): Promise<string> {
  if (source && source !== "-") {
    try {
      return await readFile(source, "utf8");
    } catch (err) {
      throw new CliError(
        `Failed to read file "${source}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  const text = await rt.readStdin();
  if (!text.trim()) {
    throw new CliError("No input provided. Pass --file <path> or pipe via stdin.");
  }
  return text;
}

export async function readJsonInput<T = unknown>(
  rt: CliRuntime,
  source?: string
): Promise<T> {
  const raw = await readTextInput(rt, source);
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new CliError(
      `Invalid JSON input: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export function parseOptionalInt(
  value: string | undefined,
  flagName: string
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) {
    throw new CliError(`Invalid integer for ${flagName}: ${value}`);
  }
  return n;
}

export function parseOptionalNumber(
  value: string | undefined,
  flagName: string
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new CliError(`Invalid number for ${flagName}: ${value}`);
  }
  return n;
}

export function parseCsv(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return [];
  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
