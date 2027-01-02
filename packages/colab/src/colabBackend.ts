import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { SAFE_GPU_SPEC_RE, SAFE_IDENTIFIER_RE } from "@storyloom/shared";
import { exec, execRetry, resolveColabBin, sleep } from "./exec";
import { getHfToken } from "./hfToken";
import {
  assertUsageAuthorized,
  parseSessions,
  parseUsage,
  parseWhoami,
  pickRecoveredSession,
} from "./usage";
import {
  AbortedError,
  ColabAuthError,
  type ColabBackend,
  type ColabSessionInfo,
  type PhaseOptions,
  type RemoteAction,
  type RemoteInventory,
  type Upload,
} from "./types";

export const REMOTE_JOB_DIR = "/content/h3_job";
const RC_SENTINEL_PREFIX = "__STORYLOOM_RC__=";
const REMOTE_NOT_FOUND_RE = /not found|no such session|404/i;
const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SETUP_PHASE_TIMEOUT_MS = 30 * 60_000;
const RENDER_PHASE_TIMEOUT_MS = 20 * 60_000;
const MAX_CONSECUTIVE_POLL_ERRORS = 12;

function assertSafeIdentifier(value: string, label: string): void {
  if (!SAFE_IDENTIFIER_RE.test(value)) {
    throw new Error(`Invalid ${label}: "${value}"`);
  }
}

function assertSafeGpu(value: string): void {
  if (!SAFE_GPU_SPEC_RE.test(value)) {
    throw new Error(`Invalid GPU spec: "${value}"`);
  }
}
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

const defaultInventoryCache = new Map<string, RemoteInventory>();

/** Clear cached remote file inventory for one session or all sessions. */
export function clearSessionInventoryCache(session?: string): void {
  if (session) {
    defaultInventoryCache.delete(session);
  } else {
    defaultInventoryCache.clear();
  }
}

const sha256Hex = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");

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
  /** Override in-process remote inventory cache; tests can inject an isolated Map. */
  inventoryCache?: Map<string, RemoteInventory>;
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
  const inventoryCache = options.inventoryCache ?? defaultInventoryCache;
  const inventoryInFlight = new Map<string, Promise<RemoteInventory>>();
  const retryOpts = {
    signal,
    onRetry: (attempt: number, err: Error) =>
      log(`[warn] command failed (attempt ${attempt}): ${err.message}`),
  };
  const run = (args: string[], input?: string, timeoutMs = 60_000) =>
    execRetry([bin, ...args], { ...retryOpts, input, timeoutMs });

  /**
   * Ensure remote job dirs exist and hydrate the session's remote file inventory
   * with a single `colab exec` call on first use (per session in this process).
   */
  async function ensureInventory(session: string): Promise<RemoteInventory> {
    const cached = inventoryCache.get(session);
    if (cached) return cached;
    const inflight = inventoryInFlight.get(session);
    if (inflight) return inflight;

    const promise = (async (): Promise<RemoteInventory> => {
      const py = [
        "import hashlib, json, pathlib",
        "job_dir = pathlib.Path(" + JSON.stringify(REMOTE_JOB_DIR) + ")",
        "refs_dir = job_dir / 'refs'",
        "shots_dir = job_dir / 'shots'",
        "out_dir = job_dir / 'out'",
        "refs_dir.mkdir(parents=True, exist_ok=True)",
        "shots_dir.mkdir(parents=True, exist_ok=True)",
        "refs = {p.name: p.stat().st_size for p in refs_dir.iterdir() if p.is_file()}",
        "out = [p.name for p in out_dir.iterdir() if p.is_file()] if out_dir.is_dir() else []",
        "worker = {}",
        "for name in ('remote_worker.py', 'weights.py', 'hf.env'):",
        "    p = job_dir / name",
        "    if p.is_file():",
        "        worker[name] = hashlib.sha256(p.read_bytes()).hexdigest()",
        "print(json.dumps({'refs': refs, 'worker': worker, 'out': out}))",
      ].join("\n");
      const { stdout } = await run(["exec", "-s", session], py, 30_000);
      let inv: RemoteInventory = { refs: {}, worker: {} };
      try {
        const lines = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
        const parsed = JSON.parse(lines[lines.length - 1] ?? "{}");
        if (parsed && typeof parsed === "object") {
          inv = {
            refs:
              parsed.refs && typeof parsed.refs === "object"
                ? (parsed.refs as Record<string, number>)
                : {},
            worker:
              parsed.worker && typeof parsed.worker === "object"
                ? (parsed.worker as Record<string, string>)
                : {},
            out: Array.isArray(parsed.out)
              ? new Set(parsed.out.filter((x: unknown): x is string => typeof x === "string"))
              : new Set<string>(),
            shots: new Set<string>(),
          };
        }
      } catch {
        inv = { refs: {}, worker: {} };
      }
      inventoryCache.set(session, inv);
      const refCount = Object.keys(inv.refs).length;
      if (refCount > 0) {
        log(`[upload] 远端已有 ${refCount} 张参考图缓存`);
      }
      return inv;
    })().finally(() => {
      inventoryInFlight.delete(session);
    });

    inventoryInFlight.set(session, promise);
    return promise;
  }

  async function uploadWorkerFiles(session: string): Promise<void> {
    const inv = await ensureInventory(session);
    const uploaded: string[] = [];

    for (const { name, local } of REMOTE_WORKER_FILES) {
      const localHash = sha256Hex(readFileSync(local));
      if (inv.worker[name] === localHash) continue;
      await run(["upload", "-s", session, local, `${REMOTE_JOB_DIR}/${name}`]);
      inv.worker[name] = localHash;
      uploaded.push(name);
    }

    const tokenUploaded = await uploadHfToken(session, inv);
    if (tokenUploaded) uploaded.push("hf.env");

    if (uploaded.length === 0) {
      log("[upload] worker 脚本无变更，跳过上传");
    } else {
      log(`[upload] 同步 worker: ${uploaded.join(", ")}`);
    }
  }

  async function uploadHfToken(
    session: string,
    inv: RemoteInventory
  ): Promise<boolean> {
    const token = getHfToken();
    if (!token) {
      if (!inv.worker["hf.env"]) {
        log("[upload] HF_TOKEN 未设置，Hugging Face 将使用匿名下载");
      }
      return false;
    }
    const content = `HF_TOKEN=${token}\n`;
    const localHash = sha256Hex(content);
    if (inv.worker["hf.env"] === localHash) return false;

    const tmpDir = mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "storyloom-hf-"));
    chmodSync(tmpDir, 0o700);
    const tmp = path.join(tmpDir, "hf.env");
    writeFileSync(tmp, content, { mode: 0o600, flag: "wx" });
    try {
      await run(["upload", "-s", session, tmp, `${REMOTE_JOB_DIR}/hf.env`]);
      await run(
        ["exec", "-s", session],
        `import os; os.chmod(${JSON.stringify(`${REMOTE_JOB_DIR}/hf.env`)}, 0o600)`
      );
      inv.worker["hf.env"] = localHash;
      return true;
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  async function uploadSingleRef(
    session: string,
    upload: Upload
  ): Promise<boolean> {
    const inv = await ensureInventory(session);
    if (inv.refs[upload.name] === upload.size) {
      return false;
    }
    await run(["upload", "-s", session, upload.local, upload.remote]);
    inv.refs[upload.name] = upload.size;
    return true;
  }

  async function runRemotePhase(
    session: string,
    action: RemoteAction,
    shotId?: string,
    opts?: PhaseOptions
  ): Promise<void> {
    assertSafeIdentifier(session, "session");
    if (shotId !== undefined) assertSafeIdentifier(shotId, "shotId");

    const tag = shotId ? `${action}_${shotId}` : action;
    const nonce = randomBytes(6).toString("hex");
    const sentinelPrefix = `${RC_SENTINEL_PREFIX}${nonce}:`;
    const sentinelRe = new RegExp(`(?:^|\\n)__STORYLOOM_RC__=(?:${nonce}:)?(\\d+)\\r?\\n?`);
    const logFile = `${REMOTE_JOB_DIR}/${tag}.log`;
    const rcFile = `${REMOTE_JOB_DIR}/${tag}.rc`;
    const lockFile = `${REMOTE_JOB_DIR}/${tag}.${nonce}.launched`;
    const childEnv: Record<string, string> = {
      PYTHONUNBUFFERED: "1",
      H3_ACTION: action,
      ...(shotId ? { H3_SHOT_ID: shotId } : {}),
      ...(opts?.prefetchRef2va ? { H3_PREFETCH_REF2VA: "1" } : {}),
    };

    const runnerPy = [
      "import os, pathlib, subprocess, sys",
      `log_path = pathlib.Path(${JSON.stringify(logFile)})`,
      `rc_path = pathlib.Path(${JSON.stringify(rcFile)})`,
      `env = {**os.environ, **${JSON.stringify(childEnv)}}`,
      "with open(log_path, 'wb', buffering=0) as lf:",
      `    p = subprocess.run([sys.executable, ${JSON.stringify(`${REMOTE_JOB_DIR}/remote_worker.py`)}], env=env, stdout=lf, stderr=subprocess.STDOUT)`,
      "    rc = p.returncode",
      "    rc_path.write_text(str(rc), encoding='utf-8')",
      `    lf.write((f"\\n{${JSON.stringify(sentinelPrefix)}}{rc}\\n").encode('utf-8'))`,
    ].join("\n");

    const launchPy = [
      "import os, pathlib, subprocess, sys",
      `lock_path = pathlib.Path(${JSON.stringify(lockFile)})`,
      "try:",
      "    fd = os.open(str(lock_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)",
      "    os.close(fd)",
      "except FileExistsError:",
      "    print('ALREADY_LAUNCHED')",
      "    raise SystemExit(0)",
      `pathlib.Path(${JSON.stringify(rcFile)}).unlink(missing_ok=True)`,
      `pathlib.Path(${JSON.stringify(logFile)}).write_text('', encoding='utf-8')`,
      `subprocess.Popen([sys.executable, '-c', ${JSON.stringify(runnerPy)}], start_new_session=True)`,
      "print('LAUNCHED')",
    ].join("\n");

    log(`[phase] Launching detached remote phase: ${tag}`);
    await run(["exec", "-s", session], launchPy);

    const tmpLog = path.join(
      process.env.TMPDIR ?? "/tmp",
      `storyloom-poll-${tag}-${nonce}.log`
    );
    const tmpRc = path.join(
      process.env.TMPDIR ?? "/tmp",
      `storyloom-poll-${tag}-${nonce}.rc`
    );
    const phaseTimeoutMs =
      action === "setup" ? SETUP_PHASE_TIMEOUT_MS : RENDER_PHASE_TIMEOUT_MS;
    const deadline = Date.now() + phaseTimeoutMs;
    let offset = 0;
    let retrySoon = false;
    let consecutiveErrors = 0;

    try {
      for (;;) {
        if (Date.now() > deadline) {
          throw new Error(
            `Remote phase '${tag}' timed out after ${Math.round(phaseTimeoutMs / 60_000)}m`
          );
        }
        const waitMs = retrySoon ? Math.min(pollSec * 1000, 2_000) : pollSec * 1000;
        await sleep(waitMs, signal);
        let data: Buffer;
        try {
          await exec([bin, "download", "-s", session, logFile, tmpLog], {
            signal,
            timeoutMs: 10_000,
          });
          data = readFileSync(tmpLog);
          retrySoon = false;
          consecutiveErrors = 0;
        } catch (err) {
          if (
            err instanceof AbortedError ||
            err instanceof ColabAuthError ||
            signal?.aborted
          ) {
            throw err;
          }
          const msg = (err as Error).message;
          consecutiveErrors += 1;
          if (
            REMOTE_NOT_FOUND_RE.test(msg) &&
            consecutiveErrors >= 3
          ) {
            throw new Error(`Remote session '${session}' unavailable during '${tag}': ${msg}`);
          }
          if (consecutiveErrors >= MAX_CONSECUTIVE_POLL_ERRORS) {
            throw new Error(
              `Remote phase '${tag}' aborted after ${consecutiveErrors} consecutive poll failures: ${msg}`
            );
          }
          retrySoon = true;
          log(`[warn] poll transient error (${consecutiveErrors}/${MAX_CONSECUTIVE_POLL_ERRORS}: ${msg}), continuing...`);
          continue;
        }

        const start = Math.min(offset, data.length);
        const rawChunk = data.subarray(start).toString("utf-8");
        offset = data.length;

        const tailWindow = data.subarray(Math.max(0, data.length - 512)).toString("utf-8");
        const match = sentinelRe.exec(tailWindow);
        let rc = match ? Number(match[1]) : null;
        const cleanChunk = rawChunk.replace(sentinelRe, "");

        if (cleanChunk.trimEnd()) log(cleanChunk.trimEnd());

        if (rc === null && rawChunk.length === 0) {
          // Best-effort check of rcFile if log stopped growing (guards against truncated sentinel).
          try {
            await exec([bin, "download", "-s", session, rcFile, tmpRc], {
              signal,
              timeoutMs: 8_000,
            });
            const rcText = readFileSync(tmpRc, "utf-8").trim();
            if (/^\d+$/.test(rcText)) {
              rc = Number(rcText);
            }
          } catch {
            // rcFile not written yet.
          }
        }

        if (rc !== null) {
          if (rc !== 0) {
            throw new Error(`Remote phase '${tag}' exited with status ${rc}`);
          }
          if (action === "render" && shotId) {
            inventoryCache.get(session)?.out?.add(`${shotId}.mp4`);
          }
          return;
        }
      }
    } finally {
      rmSync(tmpLog, { force: true });
      rmSync(tmpRc, { force: true });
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
    assertSafeIdentifier(name, "session");
    if (FORBIDDEN_PROTO_KEYS.has(name)) {
      throw new Error(`Forbidden session name: ${name}`);
    }
    const storePath = sessionStorePath;
    mkdirSync(path.dirname(storePath), { recursive: true });
    const current: Record<string, unknown> = Object.create(null);
    if (existsSync(storePath)) {
      const parsed = JSON.parse(readFileSync(storePath, "utf-8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (!FORBIDDEN_PROTO_KEYS.has(k)) current[k] = v;
        }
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
    const tmpStore = `${storePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(tmpStore, JSON.stringify(current, null, 2), { mode: 0o600 });
    renameSync(tmpStore, storePath);
    chmodSync(storePath, 0o600);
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
  async function recoverAllocated(
    session: string,
    gpu: string,
    beforeEndpoints?: ReadonlySet<string>
  ): Promise<ColabSessionInfo | null> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const live = await fetchSessions(false);
        const found = pickRecoveredSession(live, session, gpu, beforeEndpoints);
        if (found) {
          if (found.name !== session) {
            await bindSession(session, found, false);
          }
          log(
            `[colab] Recovered assignment ${found.endpoint} (${found.gpu}) as session ${session}`
          );
          return found;
        }
        if (attempt === 1) {
          await new Promise((r) => setTimeout(r, 2000));
        }
      } catch (err) {
        if (err instanceof ColabAuthError) throw err;
        log(`[warn] session reconcile after allocate failed: ${(err as Error).message}`);
        if (attempt === 1) {
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }
    return null;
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

    async whoami() {
      try {
        const { stdout } = await exec([bin, "whoami"], {
          signal,
          timeoutMs: 15_000,
        });
        return parseWhoami(stdout);
      } catch {
        return null;
      }
    },

    async listSessions() {
      return fetchSessions(true);
    },

    async registerSession(name, info) {
      await bindSession(name, info, true);
    },

    async allocate(session, gpu) {
      assertSafeIdentifier(session, "session");
      assertSafeGpu(gpu);
      inventoryCache.delete(session);
      const beforeLive = await fetchSessions(false).catch(() => []);
      const beforeEndpoints = new Set(beforeLive.map((s) => s.endpoint));

      log(`$ colab new -s ${session} --gpu ${gpu}`);
      try {
        await exec([bin, "new", "-s", session, "--gpu", gpu], {
          signal,
          timeoutMs: allocateTimeoutMs,
        });
      } catch (err) {
        if (err instanceof ColabAuthError) throw err;
        const recovered = await recoverAllocated(session, gpu, beforeEndpoints);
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
          return { recovered: true, sessionInfo: recovered };
        }
        throw err;
      }
    },

    async uploadWorker(session) {
      log(`[upload] Uploading remote worker -> ${session}`);
      await uploadWorkerFiles(session);
    },

    async prepare(session, jobJson, uploads) {
      await ensureInventory(session);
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
      await uploadWorkerFiles(session);
      for (const [i, upload] of uploads.entries()) {
        const uploaded = await uploadSingleRef(session, upload);
        log(
          `[upload] 参考图 ${i + 1}/${uploads.length} ${upload.name}${uploaded ? "" : " (已缓存跳过)"}`
        );
      }
    },

    async uploadShotSpec(session, shotId, shotJson) {
      const inv = await ensureInventory(session);
      const tmp = path.join(
        process.env.TMPDIR ?? "/tmp",
        `storyloom-shot-${shotId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`
      );
      await Bun.write(tmp, shotJson);
      try {
        await run([
          "upload",
          "-s",
          session,
          tmp,
          `${REMOTE_JOB_DIR}/shots/${shotId}.json`,
        ]);
        inv.shots?.add(shotId);
      } finally {
        await Bun.file(tmp).delete().catch(() => {});
      }
    },

    uploadRef: uploadSingleRef,

    phase: runRemotePhase,

    async remoteClipExists(session, fileName) {
      const cached = inventoryCache.get(session);
      if (cached?.out) {
        return cached.out.has(fileName);
      }
      const outDir = `${REMOTE_JOB_DIR}/out`;
      let lastErr: Error = new Error("unreachable");
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const { stdout } = await exec([bin, "ls", "-s", session, outDir], {
            signal,
            timeoutMs: 20_000,
          });
          return stdout.split(/\r?\n/).some((line) => line.trim() === fileName);
        } catch (err) {
          if (err instanceof AbortedError || err instanceof ColabAuthError) {
            throw err;
          }
          lastErr = err as Error;
          if (REMOTE_NOT_FOUND_RE.test(lastErr.message)) {
            return false;
          }
          if (attempt < 3) {
            retryOpts.onRetry(attempt, lastErr);
            await sleep(2000 * attempt, signal);
          }
        }
      }
      throw lastErr;
    },

    async download(session, fileName, localPath) {
      assertSafeIdentifier(session, "session");
      assertSafeIdentifier(fileName, "fileName");
      log(`[download] Downloading ${fileName} from ${session}...`);
      const aborted = Boolean(signal?.aborted);
      await execRetry(
        [bin, "download", "-s", session, `${REMOTE_JOB_DIR}/out/${fileName}`, localPath],
        {
          onRetry: retryOpts.onRetry,
          retries: aborted ? 1 : 3,
          timeoutMs: aborted ? 30_000 : 180_000,
        }
      );
      log(`[download] Saved ${fileName}`);
    },

    async remoteMetrics(session) {
      assertSafeIdentifier(session, "session");
      const tmp = path.join(
        process.env.TMPDIR ?? "/tmp",
        `storyloom-metrics-${process.pid}-${randomBytes(4).toString("hex")}.json`
      );
      try {
        await execRetry(
          [bin, "download", "-s", session, `${REMOTE_JOB_DIR}/remote_metrics.json`, tmp],
          {
            ...retryOpts,
            retries: 1,
            timeoutMs: 15_000,
          }
        );
        return JSON.parse(await Bun.file(tmp).text());
      } finally {
        await Bun.file(tmp).delete().catch(() => {});
      }
    },

    async stop(session) {
      assertSafeIdentifier(session, "session");
      inventoryCache.delete(session);
      // No signal: teardown must still run after an abort.
      await execRetry([bin, "stop", "-s", session], {
        retries: 5,
        baseDelayMs: 4000,
        timeoutMs: 60_000,
      });
    },
  };
}
