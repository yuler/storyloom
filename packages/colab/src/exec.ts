import { AbortedError, ColabAuthError } from "./types";
import { isAuthPromptText } from "./usage";

/**
 * The `colab` the user is logged in with (first on PATH). Don't hardcode an install
 * path: different installs (uv, pipx, mise) keep separate credentials/accounts.
 * Override with COLAB_BIN.
 */
export function resolveColabBin(): string {
  return process.env.COLAB_BIN || "colab";
}

export interface ExecOptions {
  input?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortedError());
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AbortedError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/** Run a command, capture output, throw on non-zero exit / timeout / abort. */
export async function exec(
  cmd: string[],
  { input, timeoutMs, signal }: ExecOptions = {}
): Promise<ExecResult> {
  if (signal?.aborted) throw new AbortedError();
  const proc = Bun.spawn(cmd, {
    stdin: input !== undefined ? new Blob([input]) : "ignore",
    stdout: "pipe",
    stderr: "pipe",
    signal,
    timeout: timeoutMs,
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (signal?.aborted) throw new AbortedError();
  if (code !== 0) {
    const combined = `${stdout}\n${stderr}`;
    if (isAuthPromptText(combined)) {
      throw new ColabAuthError();
    }
    const reason =
      proc.signalCode && timeoutMs
        ? `timed out after ${timeoutMs}ms`
        : `exit ${code}`;
    throw new Error(
      `${cmd.slice(0, 3).join(" ")} failed (${reason}): ${(stderr || stdout).trim().slice(-400)}`
    );
  }
  return { stdout, stderr };
}

export interface RetryOptions extends ExecOptions {
  retries?: number;
  baseDelayMs?: number;
  onRetry?: (attempt: number, err: Error) => void;
}

export async function execRetry(
  cmd: string[],
  { retries = 5, baseDelayMs = 3000, onRetry, ...opts }: RetryOptions = {}
): Promise<ExecResult> {
  let lastErr: Error = new Error("unreachable");
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await exec(cmd, { timeoutMs: 60_000, ...opts });
    } catch (err) {
      if (err instanceof AbortedError || err instanceof ColabAuthError) throw err;
      lastErr = err as Error;
      if (attempt < retries) {
        onRetry?.(attempt, lastErr);
        await sleep(Math.min(baseDelayMs * attempt, 15_000), opts.signal);
      }
    }
  }
  throw lastErr;
}
