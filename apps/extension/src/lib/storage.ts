import { DEFAULT_STORYLOOM_API_URL, normalizeApiUrl } from "./storyloom.ts";
import type {
  CharacterImageKind,
  EpisodeShotOption,
  PopupPreferences,
  StoryloomCharacter,
  StoryloomEpisodeSummary,
  StoryloomProject,
} from "./types.ts";

const STORAGE_KEY = "storyloom_ext_prefs_v1";
const CACHE_KEY = "storyloom_ext_form_cache_v1";

export interface FormOptionsCache {
  apiUrl: string;
  characters: StoryloomCharacter[];
  projects: StoryloomProject[];
  episodes: StoryloomEpisodeSummary[];
  episodeShots: EpisodeShotOption[];
}

export const DEFAULT_PREFERENCES: PopupPreferences = {
  apiUrl: DEFAULT_STORYLOOM_API_URL,
  targetMode: "project",
  characterId: "",
  characterKind: "portrait",
  projectId: "",
  episodeId: "",
  fillStrategy: "skip_filled",
  startShotKey: "",
};

function isValidKind(v: unknown): v is CharacterImageKind {
  return v === "portrait" || v === "avatar" || v === "real";
}

export async function loadPreferences(): Promise<PopupPreferences> {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const raw = result?.[STORAGE_KEY] as Partial<PopupPreferences> | undefined;
    if (!raw || typeof raw !== "object") {
      return { ...DEFAULT_PREFERENCES };
    }
    return {
      apiUrl: normalizeApiUrl(raw.apiUrl, DEFAULT_STORYLOOM_API_URL),
      targetMode: raw.targetMode === "character" ? "character" : "project",
      characterId: typeof raw.characterId === "string" ? raw.characterId : "",
      characterKind: isValidKind(raw.characterKind) ? raw.characterKind : "portrait",
      projectId: typeof raw.projectId === "string" ? raw.projectId : "",
      episodeId: typeof raw.episodeId === "string" ? raw.episodeId : "",
      fillStrategy:
        raw.fillStrategy === "overwrite_from" ? "overwrite_from" : "skip_filled",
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
