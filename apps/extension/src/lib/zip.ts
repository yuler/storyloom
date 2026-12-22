import { zipSync, type Zippable } from "fflate";

export interface ZipEntry {
  filename: string;
  data: Uint8Array;
}

/**
 * Bundles image bytes into an uncompressed (Store, level 0) ZIP archive.
 * Images are already compressed, so level 0 is instantaneous and lossless.
 */
export function createZipBytes(entries: ZipEntry[]): Uint8Array {
  const files: Zippable = {};
  for (const entry of entries) {
    files[entry.filename] = [entry.data, { level: 0 }];
  }
  return zipSync(files, { level: 0 });
}

export function createZipBlob(entries: ZipEntry[]): Blob {
  const bytes = createZipBytes(entries);
  return new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" });
}
