import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Job } from "@storyloom/shared";
import { REMOTE_JOB_DIR } from "./colabBackend";
import type { Upload } from "./types";

export interface PreparedRemoteJob {
  job: Job;
  /** Deduplicated list of all ref images referenced by the batch. */
  uploads: Upload[];
  /** Per-shot ref image dependencies (deduplicated per shot). */
  shotUploads: Record<string, Upload[]>;
}

export interface PreparedRemoteShot {
  shot: Job["shots"][number];
  uploads: Upload[];
}

function prepareShotWithRegistry(
  shot: Job["shots"][number],
  register: (relPath: string) => Upload
): PreparedRemoteShot {
  const out: Record<string, unknown> = { ...shot };
  const deps: Upload[] = [];
  const seenForShot = new Set<string>();
  const addDep = (u: Upload) => {
    if (!seenForShot.has(u.remote)) {
      seenForShot.add(u.remote);
      deps.push(u);
    }
  };

  if (shot.mode === "i2v") {
    if (!shot.ref_image) {
      throw new Error(`Shot '${shot.id}' has mode=i2v but no 'ref_image'.`);
    }
    const u = register(shot.ref_image);
    out.remote_ref_name = u.name;
    addDep(u);
    if (shot.last_frame) {
      const lastUpload = register(shot.last_frame);
      out.remote_last_frame_name = lastUpload.name;
      addDep(lastUpload);
    }
    if (shot.middle_frames?.length) {
      out.remote_middle_frames = shot.middle_frames.map((mf) => {
        const midUpload = register(mf.image);
        addDep(midUpload);
        return { name: midUpload.name, position: mf.position };
      });
    }
  } else if (shot.mode === "ref2va") {
    if (!shot.ref_images?.length) {
      throw new Error(`Shot '${shot.id}' has mode=ref2va but no 'ref_images'.`);
    }
    out.remote_ref_names = shot.ref_images.map((ref) => {
      const u = register(ref);
      addDep(u);
      return u.name;
    });
  }

  return { shot: out as Job["shots"][number], uploads: deps };
}

const ALLOWED_REF_IMAGE_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".bmp",
  ".avif",
]);

export interface PrepareRemoteOptions {
  /** Allow ref paths outside baseDir (only for trusted internal callers like API jobFiles). */
  allowAbsolutePaths?: boolean;
}

function createRefRegistry(baseDir: string, opts?: PrepareRemoteOptions) {
  const uploads: Upload[] = [];
  const byRemote = new Map<string, Upload>();
  const localCache = new Map<string, Upload>();
  const resolvedBase = path.resolve(baseDir);

  const register = (relPath: string): Upload => {
    const local = path.resolve(resolvedBase, relPath);
    if (
      !opts?.allowAbsolutePaths &&
      local !== resolvedBase &&
      !local.startsWith(resolvedBase + path.sep)
    ) {
      throw new Error(`Reference image path escapes job directory: ${relPath}`);
    }
    const cached = localCache.get(local);
    if (cached) return cached;

    if (!existsSync(local) || !statSync(local).isFile()) {
      throw new Error(`Reference image not found: ${local}`);
    }
    const ext = path.extname(relPath).toLowerCase();
    if (ext && !ALLOWED_REF_IMAGE_EXTS.has(ext)) {
      throw new Error(`Unsupported reference image extension '${ext}': ${relPath}`);
    }
    const data = readFileSync(local);
    const hash = createHash("sha256").update(data).digest("hex").slice(0, 16);
    const name = `${hash}${ext}`;
    const remote = `${REMOTE_JOB_DIR}/refs/${name}`;

    let entry = byRemote.get(remote);
    if (!entry) {
      entry = { local, remote, name, size: data.byteLength };
      byRemote.set(remote, entry);
      uploads.push(entry);
    }
    localCache.set(local, entry);
    return entry;
  };

  return { uploads, register };
}

/**
 * Validate a single shot's refs, assign content-addressed remote names, and
 * return the prepared shot payload + its deduplicated ref uploads.
 */
export function prepareRemoteShot(
  shot: Job["shots"][number],
  baseDir: string,
  opts?: PrepareRemoteOptions
): PreparedRemoteShot {
  const { register } = createRefRegistry(baseDir, opts);
  return prepareShotWithRegistry(shot, register);
}

/**
 * Validate refs, assign content-addressed remote names (`<sha256_16><ext>`),
 * and add the `remote_ref_name(s)` remote_worker.py expects.
 * Returns a copy of the job, deduplicated batch uploads, and per-shot upload deps.
 */
export function prepareRemoteJob(
  job: Job,
  baseDir: string,
  opts?: PrepareRemoteOptions
): PreparedRemoteJob {
  const { uploads, register } = createRefRegistry(baseDir, opts);
  const shotUploads: Record<string, Upload[]> = {};

  const shots = job.shots.map((shot) => {
    const prepared = prepareShotWithRegistry(shot, register);
    shotUploads[shot.id] = prepared.uploads;
    return prepared.shot;
  });

  return { job: { ...job, shots } as Job, uploads, shotUploads };
}
