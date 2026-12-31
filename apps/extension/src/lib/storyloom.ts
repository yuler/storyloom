import {
  StoryloomApiError,
  StoryloomHttpClient,
  type FetchLike,
} from "@storyloom/shared/httpClient";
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

export type { FetchLike };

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

export interface HealthCheckResult {
  ok: boolean;
  error?: string;
}

export class StoryloomClient {
  private readonly http: StoryloomHttpClient;

  constructor(baseUrl: string, fetchImpl?: FetchLike) {
    this.http = new StoryloomHttpClient(normalizeApiUrl(baseUrl), fetchImpl);
  }

  async checkHealth(): Promise<HealthCheckResult> {
    try {
      const body = await this.http.get<{ ok?: boolean }>("/api/health");
      return body?.ok === true
        ? { ok: true }
        : { ok: false, error: "Unexpected health response" };
    } catch (err) {
      if (err instanceof StoryloomApiError && !err.isNetworkError) {
        return { ok: false, error: `HTTP ${err.status}` };
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async listCharacters(): Promise<StoryloomCharacter[]> {
    return await this.http.get<StoryloomCharacter[]>("/api/characters");
  }

  async getCharacter(characterId: string): Promise<StoryloomCharacter> {
    return await this.http.get<StoryloomCharacter>(
      `/api/characters/${encodeURIComponent(characterId)}`,
    );
  }

  async listProjects(): Promise<StoryloomProject[]> {
    return await this.http.get<StoryloomProject[]>("/api/projects");
  }

  async getProject(projectId: string): Promise<StoryloomProject> {
    return await this.http.get<StoryloomProject>(
      `/api/projects/${encodeURIComponent(projectId)}`,
    );
  }

  async getEpisode(episodeId: string): Promise<StoryloomEpisodeDetail> {
    return await this.http.get<StoryloomEpisodeDetail>(
      `/api/episodes/${encodeURIComponent(episodeId)}`,
    );
  }

  async listProjectAssets(
    projectId: string,
    options?: { episodeId?: string; missingFirst?: boolean },
  ): Promise<StoryloomProjectAsset[]> {
    const qs = new URLSearchParams();
    if (options?.episodeId) qs.set("episodeId", options.episodeId);
    if (options?.missingFirst) qs.set("missingFirst", "true");
    const query = qs.toString();
    return await this.http.get<StoryloomProjectAsset[]>(
      `/api/projects/${encodeURIComponent(projectId)}/assets${query ? `?${query}` : ""}`,
    );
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

    await this.http.postForm<unknown>(
      `/api/project-assets/${encodeURIComponent(params.projectAssetId)}/images`,
      form,
    );
  }

  async uploadCharacterImage(params: {
    characterId: string;
    kind: CharacterImageKind;
    label: string;
    bytes: Uint8Array;
    contentType: string | null;
    filename: string;
    replace?: boolean;
    replaceImageId?: string;
  }): Promise<StoryloomCharacter | undefined> {
    const form = new FormData();
    const mime = params.contentType?.split(";")[0]?.trim() || "image/png";
    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);
    form.append("file", new Blob([copy], { type: mime }), params.filename);
    form.append("kind", params.kind);
    form.append("label", params.label);
    if (params.replaceImageId) {
      form.append("replaceImageId", params.replaceImageId);
    } else if (params.replace) {
      form.append("replace", "true");
    }

    return await this.http.postForm<StoryloomCharacter>(
      `/api/characters/${encodeURIComponent(params.characterId)}/images`,
      form,
    );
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
  }): Promise<{ asset?: { id?: string; url?: string } } | undefined> {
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

    return await this.http.postForm<{ asset?: { id?: string; url?: string } }>(
      `/api/episodes/${encodeURIComponent(params.episodeId)}/canvas/images`,
      form,
    );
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
