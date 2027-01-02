import type {
  Asset,
  CanvasData,
  CharacterStyling,
  Episode,
  EpisodeExport,
  EpisodeStoryboard,
  GenerateSubtitlesResponse,
  ImportEpisodeBundleResult,
  ProjectAsset,
  Scene,
  Shot,
  ShotKeyframePrompt,
  ShotMode,
  ShotRefineRequest,
  ShotRefineResult,
  ShotReviewStatus,
  StitchEpisodeRequest,
  StoryboardKeyframeStrategy,
  StoryboardLongTakeStrategy,
  StoryboardModeStrategy,
  StoryboardShotRefineRequest,
  VideoDefaults,
} from "@storyloom/shared";
import { jsonInit, request } from "./core";

export interface EpisodeDetail extends Episode {
  shots: Shot[];
  scenes?: Scene[];
}

export const episodesApi = {
  create: (projectId: string, data: { name: string; defaults?: VideoDefaults }) =>
    request<EpisodeDetail>(
      `/api/projects/${projectId}/episodes`,
      jsonInit("POST", data)
    ),
  get: (id: string) => request<EpisodeDetail>(`/api/episodes/${id}`),
  update: (
    id: string,
    data: {
      name?: string;
      sortOrder?: number;
      defaults?: VideoDefaults;
      archived?: boolean;
    }
  ) => request<Episode>(`/api/episodes/${id}`, jsonInit("PATCH", data)),
  saveCanvas: (id: string, canvas: CanvasData) =>
    request<{ ok: boolean; updatedAt: string }>(
      `/api/episodes/${id}/canvas`,
      jsonInit("PUT", canvas)
    ),
  saveStoryboard: (id: string, storyboard: EpisodeStoryboard) =>
    request<EpisodeStoryboard>(
      `/api/episodes/${id}/storyboard`,
      jsonInit("PUT", storyboard)
    ),
  generateStoryboard: (
    id: string,
    data: {
      story: string;
      durationSec?: number | null;
      shotCount?: number | null;
      modeStrategy?: StoryboardModeStrategy;
      keyframeStrategy?: StoryboardKeyframeStrategy;
      longTakeStrategy?: StoryboardLongTakeStrategy;
      characterIds?: string[];
      characterStylingMap?: Record<string, CharacterStyling>;
      projectAssetIds?: string[];
      styleHint?: string;
    }
  ) =>
    request<{
      createdShots: Shot[];
      createdProjectAssets?: ProjectAsset[];
      keptShotIds: string[];
      removedShotIds: string[];
      episode: EpisodeDetail;
    }>(`/api/episodes/${id}/storyboard/generate`, jsonInit("POST", data)),
  planScenes: (
    id: string,
    data: {
      story: string;
      totalDurationSec?: number | null;
      sceneCount?: number | null;
      characterIds?: string[];
      replace?: boolean;
    }
  ) =>
    request<{
      scenes: Scene[];
      newProjectAssets: ProjectAsset[];
    }>(`/api/episodes/${id}/plan-scenes`, jsonInit("POST", data)),
  extractProjectAssets: (
    id: string,
    data?: { story?: string; styleHint?: string }
  ) =>
    request<{
      createdAssets: ProjectAsset[];
      reusedAssetIds: string[];
      episodeProjectAssetIds: string[];
      allProjectAssets: ProjectAsset[];
    }>(
      `/api/episodes/${id}/storyboard/extract-assets`,
      jsonInit("POST", data ?? {})
    ),
  generateSubtitles: (id: string) =>
    request<GenerateSubtitlesResponse>(
      `/api/episodes/${id}/subtitles/generate`,
      jsonInit("POST", {})
    ),
  refineStoryboardShot: (
    id: string,
    data: Partial<StoryboardShotRefineRequest> & {
      target: ShotRefineRequest["target"];
    }
  ) =>
    request<{ refined: ShotRefineResult }>(
      `/api/episodes/${id}/storyboard/refine-shot`,
      jsonInit("POST", data)
    ),
  stitch: (id: string, data: Partial<StitchEpisodeRequest>) =>
    request<{
      exportInfo: EpisodeExport;
      skipped: Array<{ shotId: string; shotName: string; reason: string }>;
    }>(`/api/episodes/${id}/stitch`, jsonInit("POST", data)),
  exportBundle: async (id: string, fallbackName?: string) => {
    const res = await fetch(`/api/episodes/${id}/bundle`);
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`API ${res.status}: ${text}`);
    }
    const blob = await res.blob();
    const cd = res.headers.get("content-disposition") ?? "";
    const utf8Match = cd.match(/filename\*=UTF-8''([^;]+)/i);
    const asciiMatch = cd.match(/filename="([^"]+)"/i);
    const filename = utf8Match
      ? decodeURIComponent(utf8Match[1])
      : (asciiMatch?.[1] ?? `${fallbackName || id}.zip`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { filename };
  },
  importBundle: (projectId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<ImportEpisodeBundleResult>(
      `/api/projects/${projectId}/episodes/import-bundle`,
      {
        method: "POST",
        body: form,
      }
    );
  },
  delete: (id: string) =>
    request<{ ok: boolean }>(`/api/episodes/${id}`, { method: "DELETE" }),
};

export const shotsApi = {
  create: (data: {
    episodeId: string;
    sortOrder?: number;
    name?: string;
    imagePrompt?: string;
    keyframePrompts?: ShotKeyframePrompt[];
    projectAssetIds?: string[];
    prompt?: string;
    subtitle?: string;
    mode?: ShotMode;
    modeManual?: boolean;
    seed?: number;
    seedLocked?: boolean;
    continueFromPrev?: boolean;
    length?: number | null;
  }) => request<Shot>("/api/shots", jsonInit("POST", data)),
  update: (
    id: string,
    data: {
      sortOrder?: number;
      name?: string;
      imagePrompt?: string;
      keyframePrompts?: ShotKeyframePrompt[];
      prompt?: string;
      subtitle?: string;
      mode?: ShotMode;
      modeManual?: boolean;
      seed?: number;
      seedLocked?: boolean;
      continueFromPrev?: boolean;
      length?: number | null;
      reviewStatus?: ShotReviewStatus;
      reviewNote?: string;
      touchReview?: boolean;
    }
  ) => request<Shot>(`/api/shots/${id}`, jsonInit("PATCH", data)),
  acceptVersion: (
    id: string,
    data: { generationId?: string; discardOthers?: boolean } = {}
  ) =>
    request<{
      shot: Shot;
      activeGenerationId: string;
      discardedCount: number;
    }>(`/api/shots/${id}/accept-version`, jsonInit("POST", data)),
  extractLastFrame: (
    id: string,
    data: {
      action?: "attach_next" | "create_next" | "extract_only";
      generationId?: string;
      targetShotId?: string;
    } = {}
  ) =>
    request<{
      asset: Asset;
      sourceShotId: string;
      sourceGenerationId: string;
      targetShot: Shot | null;
      createdShot: boolean;
    }>(`/api/shots/${id}/extract-last-frame`, jsonInit("POST", data)),
  reorder: (episodeId: string, shotIds: string[]) =>
    request<Shot[]>("/api/shots/order", jsonInit("PUT", { episodeId, shotIds })),
  refine: (id: string, data: ShotRefineRequest) =>
    request<{ shot: Shot; refined: ShotRefineResult }>(
      `/api/shots/${id}/refine`,
      jsonInit("POST", data)
    ),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/api/shots/${id}`, { method: "DELETE" }),
};
