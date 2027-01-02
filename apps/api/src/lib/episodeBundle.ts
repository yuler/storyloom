import path from "node:path";

export class BundleError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 404 | 413 = 400
  ) {
    super(message);
    this.name = "BundleError";
  }
}

export const BUNDLE_MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

export function sanitizeBundleSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 64);
  return cleaned || fallback;
}

export function uniqueZipPath(candidate: string, used: Set<string>): string {
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  const ext = path.posix.extname(candidate);
  const base = ext ? candidate.slice(0, -ext.length) : candidate;
  let i = 2;
  while (used.has(`${base}_${i}${ext}`)) i += 1;
  const next = `${base}_${i}${ext}`;
  used.add(next);
  return next;
}

export { exportEpisodeBundle } from "./episodeBundleExport";
export { importEpisodeBundle } from "./episodeBundleImport";
