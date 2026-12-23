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

/** Colab kernel websocket drops often leave `colab exec` hung after this traceback. */
const CONNECTION_LOST_RE = /Connection was lost/;

function killHard(proc: ReturnType<typeof Bun.spawn>): void {
  try {
    proc.kill("SIGKILL");
  } catch {
    // Process already exited.
  }
}

async function readStream(
  stream: ReadableStream<Uint8Array> | undefined,
  onChunk: (full: string) => void
): Promise<string> {
  if (!stream) return "";
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
    onChunk(out);
  }
  const tail = decoder.decode();
  if (tail) {
    out += tail;
    onChunk(out);
  }
  return out;
}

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
  });

  let stdout = "";
  let stderr = "";
  let lost = false;
  let timedOut = false;

  const maybeKillLost = () => {
    if (lost || timedOut || signal?.aborted) return;
    if (CONNECTION_LOST_RE.test(stderr) || CONNECTION_LOST_RE.test(stdout)) {
      lost = true;
      killHard(proc);
    }
  };

  const onAbort = () => killHard(proc);
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer =
    timeoutMs !== undefined
      ? setTimeout(() => {
          timedOut = true;
          killHard(proc);
        }, timeoutMs)
      : undefined;

  try {
    const [out, err, code] = await Promise.all([
      readStream(proc.stdout, (full) => {
        stdout = full;
        maybeKillLost();
      }),
      readStream(proc.stderr, (full) => {
        stderr = full;
        maybeKillLost();
      }),
      proc.exited,
    ]);
    stdout = out;
    stderr = err;

    if (signal?.aborted) throw new AbortedError();
    const detail = (stderr || stdout).trim().slice(-400);
    const label = cmd.slice(0, 3).join(" ");
    if (lost) {
      throw new Error(`${label} failed (connection lost): ${detail}`);
    }
    if (timedOut) {
      throw new Error(`${label} failed (timed out after ${timeoutMs}ms): ${detail}`);
    }
    if (code !== 0) {
      const combined = `${stdout}\n${stderr}`;
      if (isAuthPromptText(combined)) {
        throw new ColabAuthError();
      }
      throw new Error(`${label} failed (exit ${code}): ${detail}`);
    }
    return { stdout, stderr };
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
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
