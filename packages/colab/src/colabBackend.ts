import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { exec, execRetry, resolveColabBin, sleep } from "./exec";
import { getHfToken } from "./hfToken";
import {
  assertUsageAuthorized,
  parseSessions,
  parseUsage,
  pickRecoveredSession,
} from "./usage";
import {
  AbortedError,
  ColabAuthError,
  type ColabBackend,
  type ColabSessionInfo,
  type RemoteAction,
} from "./types";

export const REMOTE_JOB_DIR = "/content/h3_job";
/**
 * Colab CLI assign defaults: 120s HTTP timeout × 4 POSTs + 10/20/40s backoff
 * (~9.5 min). Keep a small margin so `colab new` can finish its own retries.
 */
export const ALLOCATE_TIMEOUT_MS = 12 * 60_000;
/** Files uploaded next to each other (remote_worker.py imports weights.py). */
export const REMOTE_WORKER_FILES = ["remote_worker.py", "weights.py"].map((name) => ({
  name,
  local: path.resolve(import.meta.dir, "../remote", name),
}));

export interface ColabBackendOptions {
  signal?: AbortSignal;
  log?: (line: string) => void;
  /** Seconds between remote log polls. */
  pollSec?: number;
  colabBin?: string;
  /** Override allocate timeout; tests use a short value. */
  allocateTimeoutMs?: number;
  /** Override Colab CLI session store path; tests use a temp file. */
  sessionStorePath?: string;
}

/** Drive a real Colab VM through the local `colab` CLI. */
export function createColabBackend(
  options: ColabBackendOptions = {}
): ColabBackend {
  const { signal, log = () => {}, pollSec = 5 } = options;
  const bin = options.colabBin ?? resolveColabBin();
  const allocateTimeoutMs = options.allocateTimeoutMs ?? ALLOCATE_TIMEOUT_MS;
  const sessionStorePath =
    options.sessionStorePath ??
    path.join(os.homedir(), ".config", "colab-cli", "sessions.json");
  const retryOpts = {
    signal,
    onRetry: (attempt: number, err: Error) =>
      log(`[warn] command failed (attempt ${attempt}): ${err.message}`),
  };
  const run = (args: string[], input?: string, timeoutMs = 60_000) =>
    execRetry([bin, ...args], { ...retryOpts, input, timeoutMs });

  async function uploadWorkerFiles(session: string): Promise<void> {
    for (const { name, local } of REMOTE_WORKER_FILES) {
      await run(["upload", "-s", session, local, `${REMOTE_JOB_DIR}/${name}`]);
    }
    await uploadHfToken(session);
  }

  async function uploadHfToken(session: string): Promise<void> {
    const token = getHfToken();
    if (!token) {
      log("[upload] HF_TOKEN 未设置，Hugging Face 将使用匿名下载");
      return;
    }
    const tmp = path.join(
      process.env.TMPDIR ?? "/tmp",
      `storyloom-hf-${Date.now()}.env`
    );
    await Bun.write(tmp, `HF_TOKEN=${token}\n`);
    try {
      log("[upload] hf.env");
      await run(["upload", "-s", session, tmp, `${REMOTE_JOB_DIR}/hf.env`]);
      await run(
        ["exec", "-s", session],
        `import os; os.chmod(${JSON.stringify(`${REMOTE_JOB_DIR}/hf.env`)}, 0o600)`
      );
    } finally {
      await Bun.file(tmp).delete().catch(() => {});
    }
  }

  async function runRemotePhase(
    session: string,
    action: RemoteAction,
    shotId?: string
  ): Promise<void> {
    const tag = shotId ? `${action}_${shotId}` : action;
    const logFile = `${REMOTE_JOB_DIR}/${tag}.log`;
    const rcFile = `${REMOTE_JOB_DIR}/${tag}.rc`;
    const env = [`H3_ACTION=${action}`, ...(shotId ? [`H3_SHOT_ID=${shotId}`] : [])];

    const launchPy = [
      "import pathlib, subprocess",
      `pathlib.Path(${JSON.stringify(rcFile)}).unlink(missing_ok=True)`,
      `pathlib.Path(${JSON.stringify(logFile)}).write_text('', encoding='utf-8')`,
      `cmd = f'PYTHONUNBUFFERED=1 ${env.join(" ")} python3 ${REMOTE_JOB_DIR}/remote_worker.py > ${logFile} 2>&1; echo $? > ${rcFile}'`,
      "subprocess.Popen(['bash', '-c', cmd], start_new_session=True)",
      "print('LAUNCHED')",
    ].join("\n");
    log(`[phase] Launching detached remote phase: ${tag}`);
    await run(["exec", "-s", session], launchPy);

    let offset = 0;
    for (;;) {
      await sleep(pollSec * 1000, signal);
      const pollPy = [
        "import json, pathlib",
        `log_p = pathlib.Path(${JSON.stringify(logFile)})`,
        `rc_p = pathlib.Path(${JSON.stringify(rcFile)})`,
        "data = log_p.read_bytes() if log_p.exists() else b''",
        `chunk = data[${offset}:].decode('utf-8', errors='replace')`,
        "rc = int(rc_p.read_text().strip()) if rc_p.exists() and rc_p.read_text().strip() else None",
        "print(json.dumps({'offset': len(data), 'chunk': chunk, 'rc': rc}))",
      ].join("\n");

      let payload: { offset: number; chunk: string; rc: number | null };
      try {
        const { stdout } = await execRetry([bin, "exec", "-s", session], {
          ...retryOpts,
          signal,
          input: pollPy,
          retries: 6,
          baseDelayMs: 4000,
        });
        const lines = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
        payload = JSON.parse(lines[lines.length - 1]);
      } catch (err) {
        if (signal?.aborted) throw err;
        log(`[warn] poll transient error (${(err as Error).message}), continuing...`);
        continue;
      }

      if (payload.chunk) log(payload.chunk.trimEnd());
      offset = payload.offset ?? offset;
      if (payload.rc !== null && payload.rc !== undefined) {
        if (payload.rc !== 0) {
          throw new Error(`Remote phase '${tag}' exited with status ${payload.rc}`);
        }
        return;
      }
    }
  }

  async function fetchSessions(useSignal: boolean): Promise<ColabSessionInfo[]> {
    const { stdout, stderr } = await execRetry([bin, "sessions"], {
      ...retryOpts,
      signal: useSignal ? signal : undefined,
      retries: 2,
      baseDelayMs: 2000,
      timeoutMs: 30_000,
    });
    assertUsageAuthorized(`${stdout}\n${stderr}`);
    return parseSessions(stdout);
  }

  async function bindSession(
    name: string,
    info: ColabSessionInfo,
    useSignal: boolean
  ): Promise<void> {
    const storePath = sessionStorePath;
    mkdirSync(path.dirname(storePath), { recursive: true });
    let current: Record<string, unknown> = {};
    if (existsSync(storePath)) {
      try {
        const parsed = JSON.parse(readFileSync(storePath, "utf-8"));
        if (parsed && typeof parsed === "object") current = parsed;
      } catch {
        current = {};
      }
    }
    const shape = /high/i.test(info.shape) ? "HIGHMEM" : "STANDARD";
    current[name] = {
      name,
      token: "",
      url: "",
      endpoint: info.endpoint,
      token_expires_at: null,
      variant: info.variant.toUpperCase(),
      accelerator: info.gpu.toUpperCase() === "CPU" ? "NONE" : info.gpu.toUpperCase(),
      machine_shape: shape,
    };
    writeFileSync(storePath, JSON.stringify(current, null, 2), { mode: 0o600 });
    // Trigger colab-cli sync_sessions() so it refreshes runtime_proxy_info (token + url).
    await execRetry([bin, "sessions"], {
      ...retryOpts,
      signal: useSignal ? signal : undefined,
      retries: 2,
      baseDelayMs: 2000,
      timeoutMs: 30_000,
    });
  }

  /** If `colab new` died after the backend assigned a VM, adopt it instead of retrying. */
  async function recoverAllocated(session: string, gpu: string): Promise<boolean> {
    try {
      const live = await fetchSessions(false);
      const found = pickRecoveredSession(live, session, gpu);
      if (!found) return false;
      if (found.name !== session) {
        await bindSession(session, found, false);
      }
      log(
        `[colab] Recovered assignment ${found.endpoint} (${found.gpu}) as session ${session}`
      );
      return true;
    } catch (err) {
      if (err instanceof ColabAuthError) throw err;
      log(`[warn] session reconcile after allocate failed: ${(err as Error).message}`);
      return false;
    }
  }

  return {
    async usage() {
      const { stdout, stderr } = await execRetry([bin, "usage"], {
        ...retryOpts,
        retries: 3,
        baseDelayMs: 2000,
        timeoutMs: 30_000,
      });
      assertUsageAuthorized(`${stdout}\n${stderr}`);
      return parseUsage(stdout);
    },

    async listSessions() {
      return fetchSessions(true);
    },

    async registerSession(name, info) {
      await bindSession(name, info, true);
    },

    async allocate(session, gpu) {
      log(`$ colab new -s ${session} --gpu ${gpu}`);
      try {
        await exec([bin, "new", "-s", session, "--gpu", gpu], {
          signal,
          timeoutMs: allocateTimeoutMs,
        });
      } catch (err) {
        if (err instanceof ColabAuthError) throw err;
        const recovered = await recoverAllocated(session, gpu);
        if (signal?.aborted || err instanceof AbortedError) {
          if (recovered) {
            try {
              await execRetry([bin, "stop", "-s", session], {
                retries: 5,
                baseDelayMs: 4000,
                timeoutMs: 60_000,
              });
            } catch (stopErr) {
              log(
                `[warn] colab stop after aborted allocate failed: ${(stopErr as Error).message}`
              );
            }
          }
          throw err instanceof AbortedError ? err : new AbortedError();
        }
        if (recovered) {
          log(`[colab] Session ${session} is active after allocate error; continuing`);
          return;
        }
        throw err;
      }
    },

    async uploadWorker(session) {
      log(`[upload] Uploading remote worker -> ${session}`);
      await run(
        ["exec", "-s", session],
        `import pathlib; pathlib.Path('${REMOTE_JOB_DIR}/refs').mkdir(parents=True, exist_ok=True)`
      );
      await uploadWorkerFiles(session);
    },

    async prepare(session, jobJson, uploads) {
      log(`[upload] Preparing job.json + ${uploads.length} ref(s) -> ${session}`);
      await run(
        ["exec", "-s", session],
        `import pathlib; pathlib.Path('${REMOTE_JOB_DIR}/refs').mkdir(parents=True, exist_ok=True)`
      );
      const tmp = path.join(
        process.env.TMPDIR ?? "/tmp",
        `storyloom-job-${Date.now()}.json`
      );
      await Bun.write(tmp, jobJson);
      try {
        log("[upload] job.json");
      await run(["upload", "-s", session, tmp, `${REMOTE_JOB_DIR}/job.json`]);
      } finally {
        await Bun.file(tmp).delete().catch(() => {});
      }
      log("[upload] remote_worker.py + weights.py");
      await uploadWorkerFiles(session);
      for (const [i, { local, remote }] of uploads.entries()) {
        log(`[upload] 参考图 ${i + 1}/${uploads.length} ${path.basename(remote)}`);
        await run(["upload", "-s", session, local, remote]);
      }
      log("[upload] 上传完成，准备启动远端任务");
    },

    phase: runRemotePhase,

    async remoteClipExists(session, fileName) {
      const py = `import pathlib; p = pathlib.Path('${REMOTE_JOB_DIR}/out/${fileName}'); print('EXISTS' if (p.is_file() and p.stat().st_size > 0) else 'MISSING')`;
      const { stdout } = await run(["exec", "-s", session], py, 30_000);
      return stdout.includes("EXISTS");
    },

    async download(session, fileName, localPath) {
      log(`[download] Downloading ${fileName} from ${session}...`);
      // No signal: an already-rendered clip should finish transferring even if
      // the batch is aborted; `colab download` (Contents REST API) runs safely
      // alongside `colab exec` (Kernel WebSocket) on the same session.
      await execRetry(
        [bin, "download", "-s", session, `${REMOTE_JOB_DIR}/out/${fileName}`, localPath],
        {
          onRetry: retryOpts.onRetry,
          timeoutMs: 180_000,
        }
      );
      log(`[download] Saved ${fileName}`);
    },

    async remoteMetrics(session) {
      const tmp = path.join(
        process.env.TMPDIR ?? "/tmp",
        `storyloom-metrics-${Date.now()}.json`
      );
      try {
        await run([
          "download",
          "-s",
          session,
          `${REMOTE_JOB_DIR}/remote_metrics.json`,
          tmp,
        ]);
        return JSON.parse(await Bun.file(tmp).text());
      } finally {
        await Bun.file(tmp).delete().catch(() => {});
      }
    },

    async stop(session) {
      // No signal: teardown must still run after an abort.
      await execRetry([bin, "stop", "-s", session], {
        retries: 5,
        baseDelayMs: 4000,
        timeoutMs: 60_000,
      });
    },
  };
}
