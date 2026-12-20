import type {
  Asset,
  CanvasData,
  Character,
  Episode,
  Project,
  Shot,
  ShotMode,
  VideoDefaults,
} from "@storyloom/shared";

export interface ProjectWithEpisodes extends Project {
  episodes: Array<Omit<Episode, "canvas">>;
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
    }) => request<ProjectWithEpisodes>("/api/projects", jsonInit("POST", data)),
    update: (
      id: string,
      data: {
        name?: string;
        stylePrefix?: string;
        styleSuffix?: string;
        defaults?: VideoDefaults;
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
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/episodes/${id}`, { method: "DELETE" }),
  },
  shots: {
    create: (data: {
      episodeId: string;
      name?: string;
      prompt?: string;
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
    create: (data: { name: string; description?: string; outfit?: string }) =>
      request<Character>("/api/characters", jsonInit("POST", data)),
    update: (
      id: string,
      data: { name?: string; description?: string; outfit?: string }
    ) => request<Character>(`/api/characters/${id}`, jsonInit("PATCH", data)),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/characters/${id}`, { method: "DELETE" }),
    generatePrompts: (
      id: string,
      data: { hint?: string; language?: "en" | "zh" }
    ) =>
      request<Character>(
        `/api/characters/${id}/generate-prompts`,
        jsonInit("POST", data)
      ),
    uploadImage: (
      characterId: string,
      file: File,
      label: string,
      isDefault = false
    ) => {
      const form = new FormData();
      form.append("file", file);
      form.append("label", label);
      if (isDefault) form.append("isDefault", "true");
      return request<Character>(`/api/characters/${characterId}/images`, {
        method: "POST",
        body: form,
      });
    },
    updateImage: (
      characterId: string,
      imageId: string,
      data: { label?: string; isDefault?: boolean }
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
  },
};
