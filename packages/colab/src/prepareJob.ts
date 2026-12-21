import { existsSync, statSync } from "node:fs";
import path from "node:path";
import type { Job } from "@storyloom/shared";
import { REMOTE_JOB_DIR } from "./colabBackend";
import type { Upload } from "./types";

/**
 * Validate refs and add the remote_ref_name(s) remote_worker.py expects.
 * Returns a copy of the job plus the list of files to upload.
 */
export function prepareRemoteJob(
  job: Job,
  baseDir: string
): { job: Job; uploads: Upload[] } {
  const uploads: Upload[] = [];
  const seen = new Set<string>();

  const register = (relPath: string, remoteName: string): string => {
    const local = path.resolve(baseDir, relPath);
    if (!existsSync(local) || !statSync(local).isFile()) {
      throw new Error(`Reference image not found: ${local}`);
    }
    const remote = `${REMOTE_JOB_DIR}/refs/${remoteName}`;
    if (!seen.has(remote)) {
      seen.add(remote);
      uploads.push({ local, remote });
    }
    return remoteName;
  };

  const shots = job.shots.map((shot) => {
    const out: Record<string, unknown> = { ...shot };
    if (shot.mode === "i2v") {
      if (!shot.ref_image) {
        throw new Error(`Shot '${shot.id}' has mode=i2v but no 'ref_image'.`);
      }
      out.remote_ref_name = register(
        shot.ref_image,
        `${shot.id}_${path.basename(shot.ref_image)}`
      );
    } else if (shot.mode === "ref2va") {
      if (!shot.ref_images?.length) {
        throw new Error(`Shot '${shot.id}' has mode=ref2va but no 'ref_images'.`);
      }
      out.remote_ref_names = shot.ref_images.map((ref) =>
        register(ref, `shared_${path.basename(ref)}`)
      );
    }
    return out;
  });

  return { job: { ...job, shots } as Job, uploads };
}
