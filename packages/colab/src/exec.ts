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
  onChunk: (chunk: string) => void,
  stopSignal: { stop: boolean }
): Promise<string> {
  if (!stream) return "";
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  try {
    for (;;) {
      if (stopSignal.stop) {
        await reader.cancel().catch(() => {});
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      out += chunk;
      onChunk(chunk);
    }
    if (!stopSignal.stop) {
      const tail = decoder.decode();
      if (tail) {
        out += tail;
        onChunk(tail);
      }
    }
  } catch {
    // Stream cancelled after process kill/timeout/abort.
  } finally {
    reader.releaseLock();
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
  let stderrTail = "";
  let lost = false;
  let timedOut = false;
  const stopSignal = { stop: false };

  const cancelAndKill = () => {
    stopSignal.stop = true;
    killHard(proc);
    try {
      proc.stdout?.cancel().catch(() => {});
    } catch {
      // Ignore already locked/closed stream.
    }
    try {
      proc.stderr?.cancel().catch(() => {});
    } catch {
      // Ignore already locked/closed stream.
    }
  };

  const maybeKillLost = (chunk: string) => {
    if (lost || timedOut || signal?.aborted) return;
    stderrTail = (stderrTail + chunk).slice(-256);
    if (CONNECTION_LOST_RE.test(stderrTail)) {
      lost = true;
      cancelAndKill();
    }
  };

  const onAbort = () => cancelAndKill();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer =
    timeoutMs !== undefined
      ? setTimeout(() => {
          timedOut = true;
          cancelAndKill();
        }, timeoutMs)
      : undefined;

  try {
    const stdoutPromise = readStream(proc.stdout, () => {}, stopSignal);
    const stderrPromise = readStream(
      proc.stderr,
      (chunk) => maybeKillLost(chunk),
      stopSignal
    );
    const code = await proc.exited;
    if (lost || timedOut || signal?.aborted) {
      stopSignal.stop = true;
      const grace = new Promise<string>((r) => setTimeout(() => r(""), 200));
      [stdout, stderr] = await Promise.all([
        Promise.race([stdoutPromise, grace]),
        Promise.race([stderrPromise, grace]),
      ]);
    } else {
      [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
    }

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
