import { DEFAULT_STORYLOOM_API_URL, normalizeApiUrl } from "./storyloom.ts";
import type {
  EpisodeShotOption,
  PopupPreferences,
  StoryloomCharacter,
  StoryloomEpisodeSummary,
  StoryloomProject,
} from "./types.ts";

const STORAGE_KEY = "storyloom_ext_prefs_v1";
const CACHE_KEY = "storyloom_ext_form_cache_v1";
const PATCH_QUEUE_KEY = "storyloom_ext_patch_queues_v1";

export interface FormOptionsCache {
  apiUrl: string;
  characters: StoryloomCharacter[];
  projects: StoryloomProject[];
  episodes: StoryloomEpisodeSummary[];
  episodeShots: EpisodeShotOption[];
}

export const DEFAULT_PREFERENCES: PopupPreferences = {
  apiUrl: DEFAULT_STORYLOOM_API_URL,
  topTab: "patch",
  targetMode: "project",
  characterId: "",
  projectId: "",
  episodeId: "",
  assetEpisodeFilter: "",
  fillStrategy: "overwrite_from",
  startShotKey: "",
};

export async function loadPreferences(): Promise<PopupPreferences> {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const raw = result?.[STORAGE_KEY] as Partial<PopupPreferences> | undefined;
    if (!raw || typeof raw !== "object") {
      return { ...DEFAULT_PREFERENCES };
    }
    return {
      apiUrl: normalizeApiUrl(raw.apiUrl, DEFAULT_STORYLOOM_API_URL),
      topTab: raw.topTab === "capture" ? "capture" : "patch",
      targetMode:
        raw.targetMode === "character" || raw.targetMode === "project_assets"
          ? raw.targetMode
          : "project",
      characterId: typeof raw.characterId === "string" ? raw.characterId : "",
      projectId: typeof raw.projectId === "string" ? raw.projectId : "",
      episodeId: typeof raw.episodeId === "string" ? raw.episodeId : "",
      assetEpisodeFilter:
        typeof raw.assetEpisodeFilter === "string" ? raw.assetEpisodeFilter : "",
      fillStrategy:
        raw.fillStrategy === "skip_filled" ? "skip_filled" : "overwrite_from",
      startShotKey: typeof raw.startShotKey === "string" ? raw.startShotKey : "",
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export async function savePreferences(prefs: PopupPreferences): Promise<void> {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: prefs });
  } catch {
    // Ignore storage write failures in restricted environments
  }
}

export async function loadFormCache(apiUrl: string): Promise<FormOptionsCache | null> {
  try {
    const result = await chrome.storage.local.get(CACHE_KEY);
    const raw = result?.[CACHE_KEY] as Partial<FormOptionsCache> | undefined;
    if (!raw || typeof raw !== "object" || raw.apiUrl !== apiUrl) {
      return null;
    }
    return {
      apiUrl,
      characters: Array.isArray(raw.characters) ? raw.characters : [],
      projects: Array.isArray(raw.projects) ? raw.projects : [],
      episodes: Array.isArray(raw.episodes) ? raw.episodes : [],
      episodeShots: Array.isArray(raw.episodeShots) ? raw.episodeShots : [],
    };
  } catch {
    return null;
  }
}

export async function saveFormCache(cache: FormOptionsCache): Promise<void> {
  try {
    await chrome.storage.local.set({ [CACHE_KEY]: cache });
  } catch {
    // Ignore storage write failures
  }
}

export async function loadPatchQueue(episodeId: string): Promise<string[]> {
  if (!episodeId) return [];
  try {
    const result = await chrome.storage.local.get(PATCH_QUEUE_KEY);
    const map = result?.[PATCH_QUEUE_KEY] as Record<string, unknown> | undefined;
    const raw = map?.[episodeId];
    return Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export async function savePatchQueue(
  episodeId: string,
  keys: readonly string[],
): Promise<void> {
  if (!episodeId) return;
  try {
    const result = await chrome.storage.local.get(PATCH_QUEUE_KEY);
    const prev = (result?.[PATCH_QUEUE_KEY] as Record<string, string[]> | undefined) ?? {};
    const next = { ...prev };
    if (keys.length === 0) {
      delete next[episodeId];
    } else {
      next[episodeId] = [...keys];
    }
    await chrome.storage.local.set({ [PATCH_QUEUE_KEY]: next });
  } catch {
    // Ignore storage write failures
  }
}
