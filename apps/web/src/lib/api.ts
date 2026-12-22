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
  GenerateSubtitlesResponse,
  GenerationView,
  ImportEpisodeBundleResult,
  Project,
  ProjectCastMember,
  QueueSnapshot,
  Shot,
  ShotMode,
  StitchEpisodeRequest,
  StoryboardModeStrategy,
  SyncStoryboardMode,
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
  health: () =>
    request<{ ok: boolean; deepseekConfigured?: boolean }>("/api/health"),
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
      data: { name?: string; sortOrder?: number; defaults?: VideoDefaults }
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
        durationSec: number;
        shotCount?: number | null;
        modeStrategy?: StoryboardModeStrategy;
        characterIds?: string[];
        characterStylingMap?: Record<string, CharacterStyling>;
        styleHint?: string;
      }
    ) =>
      request<EpisodeStoryboard>(
        `/api/episodes/${id}/storyboard/generate`,
        jsonInit("POST", data)
      ),
    syncStoryboard: (id: string, mode: SyncStoryboardMode) =>
      request<{
        mode: SyncStoryboardMode;
        createdShots: Shot[];
        episode: EpisodeDetail;
      }>(`/api/episodes/${id}/storyboard/sync`, jsonInit("POST", { mode })),
    generateSubtitles: (id: string) =>
      request<GenerateSubtitlesResponse>(
        `/api/episodes/${id}/subtitles/generate`,
        jsonInit("POST", {})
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
      name?: string;
      prompt?: string;
      subtitle?: string;
      mode?: ShotMode;
      modeManual?: boolean;
      seed?: number;
      length?: number | null;
    }) => request<Shot>("/api/shots", jsonInit("POST", data)),
    update: (
      id: string,
      data: {
        name?: string;
        prompt?: string;
        subtitle?: string;
        mode?: ShotMode;
        modeManual?: boolean;
        seed?: number;
        length?: number | null;
      }
    ) => request<Shot>(`/api/shots/${id}`, jsonInit("PATCH", data)),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/shots/${id}`, { method: "DELETE" }),
  },
  characters: {
    list: () => request<Character[]>("/api/characters"),
    create: (data: { name: string; summary?: string; description?: string }) =>
      request<Character>("/api/characters", jsonInit("POST", data)),
    update: (
      id: string,
      data: { name?: string; summary?: string; description?: string }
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
    saveOutfitPrompt: (characterId: string, outfitId: string, prompt: string) =>
      request<Character>(
        `/api/characters/${characterId}/outfits/${outfitId}/prompt`,
        jsonInit("PUT", { prompt })
      ),
    refineHint: (id: string, hint: string) =>
      request<{ hint: string }>(
        `/api/characters/${id}/refine-hint`,
        jsonInit("POST", { hint })
      ),
    createOutfit: (
      characterId: string,
      data: { name: string; description?: string; isDefault?: boolean }
    ) =>
      request<Character>(
        `/api/characters/${characterId}/outfits`,
        jsonInit("POST", data)
      ),
    updateOutfit: (
      characterId: string,
      outfitId: string,
      data: {
        name?: string;
        description?: string;
        isDefault?: boolean;
        sortOrder?: number;
      }
    ) =>
      request<Character>(
        `/api/characters/${characterId}/outfits/${outfitId}`,
        jsonInit("PATCH", data)
      ),
    deleteOutfit: (characterId: string, outfitId: string) =>
      request<Character>(
        `/api/characters/${characterId}/outfits/${outfitId}`,
        { method: "DELETE" }
      ),
    generateOutfitPrompt: (
      characterId: string,
      outfitId: string,
      data: { hint?: string }
    ) =>
      request<Character>(
        `/api/characters/${characterId}/outfits/${outfitId}/generate-prompt`,
        jsonInit("POST", data)
      ),
    uploadImage: (
      characterId: string,
      file: File,
      options: {
        kind: CharacterImageKind;
        label?: string;
        outfitId?: string;
        isDefault?: boolean;
      }
    ) => {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", options.kind);
      if (options.label) form.append("label", options.label);
      if (options.outfitId) form.append("outfitId", options.outfitId);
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
        outfitId?: string | null;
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
    copyFilesToClipboard: (assetIds: string[]) =>
      request<{ ok: boolean; count: number }>(
        "/api/assets/copy-files",
        jsonInit("POST", { assetIds })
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
    } = {}) => request<unknown>("/api/queue/session", jsonInit("POST", data)),
    stopSession: () =>
      request<{ ok: boolean }>("/api/queue/session/stop", jsonInit("POST", {})),
    extendSession: (minutes?: number) =>
      request<{ ok: boolean }>(
        "/api/queue/session/extend",
        jsonInit("POST", minutes ? { minutes } : {})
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
    enqueue: (data: { shotIds?: string[]; episodeId?: string }) =>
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
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/generations/${id}`, { method: "DELETE" }),
  },
};
