import {
  fetchSingleImage,
  type DownloadFailure,
  type DownloadProgress,
  type FetchBinaryResult,
} from "./downloader.ts";
import { extensionFromMimeOrUrl, formatSequenceFilename } from "./naming.ts";
import type {
  CharacterImageKind,
  ExtractedImage,
  StoryloomCharacter,
  StoryloomEpisodeDetail,
  StoryloomProject,
  StoryloomProjectAsset,
  UploadItemTarget,
} from "./types.ts";

declare const __STORYLOOM_DEFAULT_API_URL__: string | undefined;

export const DEFAULT_STORYLOOM_API_URL =
  typeof __STORYLOOM_DEFAULT_API_URL__ === "string" && __STORYLOOM_DEFAULT_API_URL__
    ? __STORYLOOM_DEFAULT_API_URL__
    : "http://127.0.0.1:17321";

export function normalizeApiUrl(
  raw: string | null | undefined,
  fallback = DEFAULT_STORYLOOM_API_URL,
): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return fallback;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return fallback;
  }
}

async function readErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text) return `HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error) {
      return parsed.error;
    }
  } catch {
    // Plain text fallback
  }
  return text.slice(0, 160);
}

export interface HealthCheckResult {
  ok: boolean;
  error?: string;
}

export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export class StoryloomClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(baseUrl: string, fetchImpl?: FetchLike) {
    this.baseUrl = normalizeApiUrl(baseUrl);
    this.fetchImpl =
      fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  async checkHealth(): Promise<HealthCheckResult> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/health`);
      if (!res.ok) {
        return { ok: false, error: `HTTP ${res.status}` };
      }
      const body = (await res.json()) as { ok?: boolean };
      return body.ok === true
        ? { ok: true }
        : { ok: false, error: "Unexpected health response" };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async listCharacters(): Promise<StoryloomCharacter[]> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/characters`);
    if (!res.ok) throw new Error(await readErrorMessage(res));
    return (await res.json()) as StoryloomCharacter[];
  }

  async getCharacter(characterId: string): Promise<StoryloomCharacter> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/characters/${encodeURIComponent(characterId)}`,
    );
    if (!res.ok) throw new Error(await readErrorMessage(res));
    return (await res.json()) as StoryloomCharacter;
  }

  async listProjects(): Promise<StoryloomProject[]> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/projects`);
    if (!res.ok) throw new Error(await readErrorMessage(res));
    return (await res.json()) as StoryloomProject[];
  }

  async getProject(projectId: string): Promise<StoryloomProject> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/projects/${encodeURIComponent(projectId)}`,
    );
    if (!res.ok) throw new Error(await readErrorMessage(res));
    return (await res.json()) as StoryloomProject;
  }

  async getEpisode(episodeId: string): Promise<StoryloomEpisodeDetail> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/episodes/${encodeURIComponent(episodeId)}`,
    );
    if (!res.ok) throw new Error(await readErrorMessage(res));
    return (await res.json()) as StoryloomEpisodeDetail;
  }

  async listProjectAssets(
    projectId: string,
    options?: { episodeId?: string; missingFirst?: boolean },
  ): Promise<StoryloomProjectAsset[]> {
    const qs = new URLSearchParams();
    if (options?.episodeId) qs.set("episodeId", options.episodeId);
    if (options?.missingFirst) qs.set("missingFirst", "true");
    const query = qs.toString();
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/projects/${encodeURIComponent(projectId)}/assets${query ? `?${query}` : ""}`,
    );
    if (!res.ok) throw new Error(await readErrorMessage(res));
    return (await res.json()) as StoryloomProjectAsset[];
  }

  async uploadProjectAssetImage(params: {
    projectAssetId: string;
    label: string;
    bytes: Uint8Array;
    contentType: string | null;
    filename: string;
  }): Promise<void> {
    const form = new FormData();
    const mime = params.contentType?.split(";")[0]?.trim() || "image/png";
    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);
    form.append("file", new Blob([copy], { type: mime }), params.filename);
    form.append("label", params.label);
    form.append("setDefault", "true");

    const res = await this.fetchImpl(
      `${this.baseUrl}/api/project-assets/${encodeURIComponent(params.projectAssetId)}/images`,
      { method: "POST", body: form },
    );
    if (!res.ok) {
      throw new Error(await readErrorMessage(res));
    }
  }

  async uploadCharacterImage(params: {
    characterId: string;
    kind: CharacterImageKind;
    label: string;
    bytes: Uint8Array;
    contentType: string | null;
    filename: string;
    replace?: boolean;
  }): Promise<void> {
    const form = new FormData();
    const mime = params.contentType?.split(";")[0]?.trim() || "image/png";
    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);
    form.append("file", new Blob([copy], { type: mime }), params.filename);
    form.append("kind", params.kind);
    form.append("label", params.label);
    if (params.replace) {
      form.append("replace", "true");
    }

    const res = await this.fetchImpl(
      `${this.baseUrl}/api/characters/${encodeURIComponent(params.characterId)}/images`,
      { method: "POST", body: form },
    );
    if (!res.ok) {
      throw new Error(await readErrorMessage(res));
    }
  }

  async uploadEpisodeCanvasImage(params: {
    episodeId: string;
    label: string;
    bytes: Uint8Array;
    contentType: string | null;
    filename: string;
    storyboardShotId?: string;
    shotId?: string;
    frameRole?: string;
    framePosition?: number;
  }): Promise<void> {
    const form = new FormData();
    const mime = params.contentType?.split(";")[0]?.trim() || "image/png";
    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);
    form.append("file", new Blob([copy], { type: mime }), params.filename);
    form.append("label", params.label);
    if (params.storyboardShotId) {
      form.append("storyboardShotId", params.storyboardShotId);
    }
    if (params.shotId) {
      form.append("shotId", params.shotId);
    }
    if (params.frameRole) {
      form.append("frameRole", params.frameRole);
    }
    if (params.framePosition !== undefined) {
      form.append("framePosition", String(params.framePosition));
    }

    const res = await this.fetchImpl(
      `${this.baseUrl}/api/episodes/${encodeURIComponent(params.episodeId)}/canvas/images`,
      { method: "POST", body: form },
    );
    if (!res.ok) {
      throw new Error(await readErrorMessage(res));
    }
  }
}

export interface UploadPlanItem {
  image: ExtractedImage;
  target: UploadItemTarget;
}

export interface UploadBatchResult {
  uploaded: number;
  failures: DownloadFailure[];
}

/**
 * Fetches and uploads planned images sequentially to Storyloom so display/canvas ordering
 * stays deterministic and progress updates smoothly.
 */
export async function uploadImagesBatch(options: {
  items: UploadPlanItem[];
  totalInChat: number;
  tabId: number;
  client: StoryloomClient;
  onProgress?: (progress: DownloadProgress) => void;
  fetchImage?: (image: ExtractedImage) => Promise<FetchBinaryResult>;
}): Promise<UploadBatchResult> {
  const { items, totalInChat, tabId, client, onProgress } = options;
  const fetchOne = options.fetchImage ?? ((img) => fetchSingleImage(img, tabId));

  const total = items.length;
  const failures: DownloadFailure[] = [];
  let completed = 0;
  let succeeded = 0;
  let failed = 0;

  for (const { image, target } of items) {
    try {
      const result = await fetchOne(image);
      const ext = extensionFromMimeOrUrl(result.contentType, result.usedUrl);
      const filename = formatSequenceFilename(
        image.index,
        Math.max(totalInChat, image.index),
        ext,
      );
      const seq = String(image.index).padStart(2, "0");
      const label = `Gemini #${seq}`;

      if (target.mode === "character") {
        await client.uploadCharacterImage({
          characterId: target.characterId,
          kind: target.kind,
          label,
          bytes: result.bytes,
          contentType: result.contentType,
          filename,
          replace: target.replace,
        });
      } else if (target.mode === "project_asset") {
        await client.uploadProjectAssetImage({
          projectAssetId: target.projectAssetId,
          label,
          bytes: result.bytes,
          contentType: result.contentType,
          filename,
        });
      } else {
        await client.uploadEpisodeCanvasImage({
          episodeId: target.episodeId,
          label,
          bytes: result.bytes,
          contentType: result.contentType,
          filename,
          storyboardShotId: target.storyboardShotId,
          shotId: target.shotId,
          frameRole: target.frameRole,
          framePosition: target.framePosition,
        });
      }
      succeeded += 1;
    } catch (err) {
      failures.push({
        index: image.index,
        url: image.originalUrl,
        reason: err instanceof Error ? err.message : String(err),
      });
      failed += 1;
    } finally {
      completed += 1;
      onProgress?.({ completed, succeeded, failed, total });
    }
  }

  return { uploaded: succeeded, failures };
}
