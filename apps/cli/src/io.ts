import { lstat, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { CliError, type CliRuntime } from "./client";
import { requireConfirmation } from "./confirm";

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

export async function assertLocalFileReadable(
  filePath: string,
  maxBytes = 500 * 1024 * 1024
): Promise<void> {
  let st;
  try {
    st = await stat(filePath);
  } catch (err) {
    throw new CliError(
      `Local file not found or unreadable "${filePath}": ${err instanceof Error ? err.message : String(err)}`,
      1
    );
  }
  if (!st.isFile()) {
    throw new CliError(`Path is not a regular file: "${filePath}"`, 1);
  }
  if (st.size > maxBytes) {
    throw new CliError(
      `Local file "${filePath}" exceeds size limit (${Math.round(maxBytes / (1024 * 1024))} MB)`,
      1
    );
  }
}

export async function safeWriteDownloadedFile(
  rt: CliRuntime,
  outPath: string,
  bytes: Uint8Array,
  action: string,
  target: string
): Promise<void> {
  let exists = false;
  try {
    const lst = await lstat(outPath);
    if (lst.isSymbolicLink()) {
      throw new CliError(`Refusing to write through symbolic link: "${outPath}"`, 1);
    }
    if (lst.isDirectory()) {
      throw new CliError(`Output path is a directory: "${outPath}"`, 1);
    }
    exists = true;
  } catch (err) {
    if (err instanceof CliError) throw err;
  }

  if (exists) {
    await requireConfirmation(rt, {
      action,
      target,
      summary: `Overwrite existing local file "${outPath}" (${bytes.byteLength} bytes).`,
    });
  } else if (rt.dryRun) {
    await requireConfirmation(rt, {
      action,
      target,
      summary: `Write local file "${outPath}" (${bytes.byteLength} bytes).`,
    });
  }

  const dir = path.dirname(outPath);
  const tmpPath = path.join(
    dir,
    `.${path.basename(outPath)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`
  );
  try {
    await writeFile(tmpPath, bytes, { flag: "wx" });
    await rename(tmpPath, outPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export function parseOptionalInt(
  value: string | undefined,
  flagName: string
): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new CliError(`Invalid integer for ${flagName}: ${value}`);
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) {
    throw new CliError(`Invalid integer for ${flagName}: ${value}`);
  }
  return n;
}

export function parseOptionalNumber(
  value: string | undefined,
  flagName: string
): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) {
    throw new CliError(`Invalid number for ${flagName}: ${value}`);
  }
  const n = Number(trimmed);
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
