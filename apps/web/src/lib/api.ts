import type {
  Asset,
  CanvasData,
  Character,
  CharacterImageKind,
  CharacterPromptTarget,
  CharacterStyling,
  Episode,
  EpisodeExport,
  EpisodeStoryboard,
  EnqueueFilter,
  GenerateSubtitlesResponse,
  GenerationView,
  HealthResponse,
  ImportEpisodeBundleResult,
  Project,
  ProjectAsset,
  ProjectAssetImage,
  ProjectAssetKind,
  ProjectCastMember,
  QueueSnapshot,
  Shot,
  ShotKeyframePrompt,
  ShotMode,
  ShotReviewStatus,
  ShotRefineRequest,
  ShotRefineResult,
  StitchEpisodeRequest,
  StoryboardKeyframeStrategy,
  StoryboardModeStrategy,
  StoryboardShotRefineRequest,
  UsageProviderFilter,
  UsageRange,
  UsageResponse,
  ColabShotStatusFilter,
  ColabUsageResponse,
  ColabUsageView,
  VideoDefaults,
} from "@storyloom/shared";

export interface ProjectWithEpisodes extends Project {
  episodes: Array<Omit<Episode, "canvas">>;
}

export interface EnqueueResult {
  queued: Array<{ shotId: string; generationId: string; taskId: string }>;
  skipped: Array<{ shotId: string; shotName: string; reason: string }>;
}

export interface EpisodeDetail extends Episode {
  shots: Shot[];
}

export function getApiErrorMessage(
  err: unknown,
  fallback = "操作失败"
): string {
  if (!(err instanceof Error)) return fallback;
  const match = /^API \d+:\s*([\s\S]+)$/.exec(err.message);
  if (match) {
    try {
      const parsed = JSON.parse(match[1]!) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error.trim().length > 0) {
        return parsed.error;
      }
    } catch {
      // Keep original message when body is not JSON.
    }
  }
  return err.message || fallback;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`API ${res.status}: ${text}`);
  }
  return (await res.json()) as T;
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export const api = {
  health: () => request<HealthResponse>("/api/health"),
  projects: {
    list: () => request<ProjectWithEpisodes[]>("/api/projects"),
    create: (data: {
      name: string;
      stylePrefix?: string;
      styleSuffix?: string;
      defaults?: VideoDefaults;
      cast?: ProjectCastMember[];
    }) => request<ProjectWithEpisodes>("/api/projects", jsonInit("POST", data)),
    update: (
      id: string,
      data: {
        name?: string;
        stylePrefix?: string;
        styleSuffix?: string;
        defaults?: VideoDefaults;
        cast?: ProjectCastMember[];
        archived?: boolean;
      }
    ) => request<Project>(`/api/projects/${id}`, jsonInit("PATCH", data)),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
    addCast: (
      projectId: string,
      data: ProjectCastMember | { members: ProjectCastMember[] }
    ) =>
      request<Project>(
        `/api/projects/${projectId}/cast`,
        jsonInit("POST", data)
      ),
    removeCast: (projectId: string, characterId: string) =>
      request<Project>(`/api/projects/${projectId}/cast/${characterId}`, {
        method: "DELETE",
      }),
  },
  projectAssets: {
    list: (
      projectId: string,
      options?: { episodeId?: string; missingFirst?: boolean }
    ) => {
      const qs = new URLSearchParams();
      if (options?.episodeId) qs.set("episodeId", options.episodeId);
      if (options?.missingFirst) qs.set("missingFirst", "true");
      const query = qs.toString();
      return request<ProjectAsset[]>(
        `/api/projects/${projectId}/assets${query ? `?${query}` : ""}`
      );
    },
    create: (
      projectId: string,
      data: {
        kind: ProjectAssetKind;
        name: string;
        description?: string;
        imagePrompt?: string;
      }
    ) =>
      request<ProjectAsset>(
        `/api/projects/${projectId}/assets`,
        jsonInit("POST", data)
      ),
    update: (
      id: string,
      data: {
        kind?: ProjectAssetKind;
        name?: string;
        description?: string;
        imagePrompt?: string;
        sortOrder?: number;
      }
    ) => request<ProjectAsset>(`/api/project-assets/${id}`, jsonInit("PATCH", data)),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/project-assets/${id}`, {
        method: "DELETE",
      }),
    uploadImage: (
      projectAssetId: string,
      file: File,
      options?: { label?: string; setDefault?: boolean }
    ) => {
      const form = new FormData();
      form.append("file", file);
      if (options?.label) form.append("label", options.label);
      if (options?.setDefault !== undefined) {
        form.append("setDefault", options.setDefault ? "true" : "false");
      }
      return request<ProjectAssetImage>(
        `/api/project-assets/${projectAssetId}/images`,
        { method: "POST", body: form }
      );
    },
    updateImage: (
      projectAssetId: string,
      imageId: string,
      data: { label?: string; isDefault?: boolean }
    ) =>
      request<ProjectAssetImage>(
        `/api/project-assets/${projectAssetId}/images/${imageId}`,
        jsonInit("PATCH", data)
      ),
    deleteImage: (projectAssetId: string, imageId: string) =>
      request<{ ok: boolean }>(
        `/api/project-assets/${projectAssetId}/images/${imageId}`,
        { method: "DELETE" }
      ),
  },
  episodes: {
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
      URL.revokeObjectURL(url);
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
  },
  shots: {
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
  },
  characters: {
    list: () => request<Character[]>("/api/characters"),
    create: (data: {
      name: string;
      summary?: string;
      description?: string;
      voiceProfile?: string;
      projectId?: string;
    }) => request<Character>("/api/characters", jsonInit("POST", data)),
    update: (
      id: string,
      data: {
        name?: string;
        summary?: string;
        description?: string;
        voiceProfile?: string;
      }
    ) => request<Character>(`/api/characters/${id}`, jsonInit("PATCH", data)),
    reorder: (ids: string[]) =>
      request<{ ok: boolean }>("/api/characters/order", jsonInit("PUT", { ids })),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/characters/${id}`, { method: "DELETE" }),
    generatePrompts: (
      id: string,
      data: {
        target: CharacterPromptTarget;
        itemKey?: string;
        label?: string;
        hint?: string;
      }
    ) =>
      request<Character>(
        `/api/characters/${id}/generate-prompts`,
        jsonInit("POST", data)
      ),
    savePrompt: (id: string, target: CharacterPromptTarget, prompt: string) =>
      request<Character>(
        `/api/characters/${id}/prompts/${target}`,
        jsonInit("PUT", { prompt })
      ),
    savePromptGroup: (
      id: string,
      kind: CharacterPromptTarget,
      items: Array<{ key: string; label: string; prompt: string }>
    ) =>
      request<Character>(
        `/api/characters/${id}/prompts`,
        jsonInit("PUT", { kind, items })
      ),
    refineHint: (id: string, hint: string) =>
      request<{ hint: string }>(
        `/api/characters/${id}/refine-hint`,
        jsonInit("POST", { hint })
      ),
    generateVoiceProfile: (
      id: string,
      data: {
        name?: string;
        summary?: string;
        description?: string;
        currentVoiceProfile?: string;
      }
    ) =>
      request<{ voiceProfile: string }>(
        `/api/characters/${id}/generate-voice-profile`,
        jsonInit("POST", data)
      ),
    uploadImage: (
      characterId: string,
      file: File,
      options: {
        kind: CharacterImageKind;
        label?: string;
        isDefault?: boolean;
      }
    ) => {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", options.kind);
      if (options.label) form.append("label", options.label);
      if (options.isDefault) form.append("isDefault", "true");
      return request<Character>(`/api/characters/${characterId}/images`, {
        method: "POST",
        body: form,
      });
    },
    updateImage: (
      characterId: string,
      imageId: string,
      data: {
        label?: string;
        kind?: CharacterImageKind;
        isDefault?: boolean;
      }
    ) =>
      request<Character>(
        `/api/characters/${characterId}/images/${imageId}`,
        jsonInit("PATCH", data)
      ),
    deleteImage: (characterId: string, imageId: string) =>
      request<Character>(`/api/characters/${characterId}/images/${imageId}`, {
        method: "DELETE",
      }),
  },
  assets: {
    upload: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return request<Asset>("/api/assets", { method: "POST", body: form });
    },
    copyFilesToClipboard: (assetIds: string[], text?: string) =>
      request<{
        ok: boolean;
        count: number;
        unsupported?: boolean;
        error?: string;
      }>(
        "/api/assets/copy-files",
        jsonInit("POST", text ? { assetIds, text } : { assetIds })
      ),
    readClipboardImages: () =>
      request<{
        files: Array<{ name: string; mimeType: string; dataBase64: string }>;
      }>("/api/assets/clipboard-images", jsonInit("POST", {})),
    pasteFromClipboard: (kind: "image" | "video") =>
      request<{ asset: Asset | null }>(
        "/api/assets/paste-from-clipboard",
        jsonInit("POST", { kind })
      ),
  },
  queue: {
    get: () => request<QueueSnapshot>("/api/queue"),
    sync: () =>
      request<{ balance: number | null; ratePerHour: number | null }>(
        "/api/queue/sync",
        jsonInit("POST", {})
      ),
    createSession: (data: {
      gpu?: string;
      budget?: number | null;
      idleTimeoutMin?: number;
      autoStopWhenDone?: boolean;
    } = {}) => request<unknown>("/api/queue/session", jsonInit("POST", data)),
    stopSession: () =>
      request<{ ok: boolean }>("/api/queue/session/stop", jsonInit("POST", {})),
    extendSession: (minutes?: number) =>
      request<{ ok: boolean; idleDeadlineAt: string }>(
        "/api/queue/session/extend",
        jsonInit("POST", minutes ? { minutes } : {})
      ),
    setAutoStop: (enabled: boolean) =>
      request<{ ok: boolean; autoStopWhenDone: boolean }>(
        "/api/queue/session/auto-stop",
        jsonInit("POST", { enabled })
      ),
    addBudget: (add: number) =>
      request<{ budget: number }>(
        "/api/queue/session/budget",
        jsonInit("POST", { add })
      ),
    reorderTasks: (taskIds: string[]) =>
      request<{ ok: boolean }>(
        "/api/queue/tasks/reorder",
        jsonInit("POST", { taskIds })
      ),
    stopExternalSession: (name: string) =>
      request<{ ok: boolean }>(
        `/api/queue/sessions/${encodeURIComponent(name)}/stop`,
        jsonInit("POST", {})
      ),
    enqueue: (data: {
      shotIds?: string[];
      episodeId?: string;
      filter?: EnqueueFilter;
      statuses?: ShotReviewStatus[];
      note?: string;
    }) =>
      request<EnqueueResult>("/api/queue/enqueue", jsonInit("POST", data)),
    start: (data: { budget?: number } = {}) =>
      request<unknown>("/api/queue/start", jsonInit("POST", data)),
    stop: () => request<unknown>("/api/queue/stop", jsonInit("POST", {})),
    refreshBalance: () =>
      request<{ balance: number | null; ratePerHour: number | null }>(
        "/api/queue/balance",
        jsonInit("POST", {})
      ),
    cancelTask: (id: string) =>
      request<{ ok: boolean }>(`/api/queue/tasks/${id}`, { method: "DELETE" }),
    retryTask: (id: string) =>
      request<EnqueueResult>(
        `/api/queue/tasks/${id}/retry`,
        jsonInit("POST", {})
      ),
    clearFinished: () =>
      request<{ ok: boolean; cleared: number }>(
        "/api/queue/tasks/clear-finished",
        jsonInit("POST", {})
      ),
  },
  generations: {
    list: (episodeId: string) =>
      request<GenerationView[]>(`/api/generations?episodeId=${episodeId}`),
    update: (id: string, data: { note?: string; discarded?: boolean }) =>
      request<{
        id: string;
        shotId: string;
        status: string;
        note: string;
        discardedAt: string | null;
        completedAt: string | null;
      }>(`/api/generations/${id}`, jsonInit("PATCH", data)),
    purgeDiscarded: (data: { episodeId?: string; shotId?: string } = {}) =>
      request<{ ok: boolean; deletedCount: number; freedBytes: number }>(
        "/api/generations/purge-discarded",
        jsonInit("POST", data)
      ),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/generations/${id}`, { method: "DELETE" }),
  },
  usage: {
    list: (params?: {
      range?: UsageRange;
      provider?: UsageProviderFilter;
      page?: number;
      pageSize?: number;
    }) => {
      const search = new URLSearchParams();
      if (params?.range) search.set("range", params.range);
      if (params?.provider) search.set("provider", params.provider);
      if (params?.page) search.set("page", String(params.page));
      if (params?.pageSize) search.set("pageSize", String(params.pageSize));
      const qs = search.toString();
      return request<UsageResponse>(`/api/usage${qs ? `?${qs}` : ""}`);
    },
    colab: (params?: {
      range?: UsageRange;
      view?: ColabUsageView;
      gpu?: string;
      mode?: string;
      status?: ColabShotStatusFilter;
      account?: string;
      project?: string;
      episode?: string;
      page?: number;
      pageSize?: number;
    }) => {
      const search = new URLSearchParams();
      if (params?.range) search.set("range", params.range);
      if (params?.view) search.set("view", params.view);
      if (params?.gpu && params.gpu !== "all") search.set("gpu", params.gpu);
      if (params?.mode && params.mode !== "all")
        search.set("mode", params.mode);
      if (params?.status && params.status !== "all")
        search.set("status", params.status);
      if (params?.account && params.account !== "all")
        search.set("account", params.account);
      if (params?.project && params.project !== "all")
        search.set("project", params.project);
      if (params?.episode && params.episode !== "all")
        search.set("episode", params.episode);
      if (params?.page) search.set("page", String(params.page));
      if (params?.pageSize) search.set("pageSize", String(params.pageSize));
      const qs = search.toString();
      return request<ColabUsageResponse>(
        `/api/usage/colab${qs ? `?${qs}` : ""}`
      );
    },
  },
};
