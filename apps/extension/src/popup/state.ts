import { fetchSingleImage, type FetchBinaryResult } from "../lib/downloader.ts";
import {
  CANVAS_ONLY_KEY,
  computeCharacterAssignments,
  computeEpisodeAssignments,
  type CharacterSlotRole,
} from "../lib/mapping.ts";
import { DEFAULT_PREFERENCES } from "../lib/storage.ts";
import type {
  EpisodeShotOption,
  ExtractedImage,
  PopupPreferences,
  ScanResult,
  StoryloomCharacter,
  StoryloomEpisodeDetail,
  StoryloomEpisodeSummary,
  StoryloomProject,
  StoryloomProjectAsset,
} from "../lib/types.ts";

export interface PopupState {
  activeTabId: number | null;
  lastScan: ScanResult | null;
  selectedIndices: Set<number>;
  lastAnchorIndex: number | null;
  defaultArchiveName: string;
  isBusy: boolean;
  prefs: PopupPreferences;
  apiOnline: boolean;
  characters: StoryloomCharacter[];
  projects: StoryloomProject[];
  episodes: StoryloomEpisodeSummary[];
  episodeShots: EpisodeShotOption[];
  projectAssetSlots: EpisodeShotOption[];
  currentEpisodeDetail: StoryloomEpisodeDetail | null;
  currentProjectAssets: StoryloomProjectAsset[];
  allProjectAssets: StoryloomProjectAsset[];
  shotOverrides: Map<number, string>;
  binaryCache: Map<string, FetchBinaryResult>;
  previewUrlCache: Map<string, string>;
  previewObjectUrls: string[];
}

export function createPopupState(): PopupState {
  return {
    activeTabId: null,
    lastScan: null,
    selectedIndices: new Set<number>(),
    lastAnchorIndex: null,
    defaultArchiveName: "gemini-images.zip",
    isBusy: false,
    prefs: { ...DEFAULT_PREFERENCES },
    apiOnline: false,
    characters: [],
    projects: [],
    episodes: [],
    episodeShots: [],
    projectAssetSlots: [],
    currentEpisodeDetail: null,
    currentProjectAssets: [],
    allProjectAssets: [],
    shotOverrides: new Map<number, string>(),
    binaryCache: new Map<string, FetchBinaryResult>(),
    previewUrlCache: new Map<string, string>(),
    previewObjectUrls: [],
  };
}

export function getActiveSlotOptions(state: PopupState): EpisodeShotOption[] {
  return state.prefs.targetMode === "project_assets"
    ? state.projectAssetSlots
    : state.episodeShots;
}

export function clearPreviewCache(state: PopupState): void {
  state.binaryCache.clear();
  state.previewUrlCache.clear();
  for (const url of state.previewObjectUrls.splice(0)) {
    URL.revokeObjectURL(url);
  }
}

export function getSelectedImages(state: PopupState): ExtractedImage[] {
  if (!state.lastScan) return [];
  return state.lastScan.images.filter((img) => state.selectedIndices.has(img.index));
}

export async function fetchImageCached(
  state: PopupState,
  image: ExtractedImage,
): Promise<FetchBinaryResult> {
  const cached = state.binaryCache.get(image.originalUrl);
  if (cached) return cached;
  if (!state.activeTabId) throw new Error("No active Gemini tab");
  const result = await fetchSingleImage(image, state.activeTabId);
  state.binaryCache.set(image.originalUrl, result);
  return result;
}

export async function resolvePreviewUrl(
  state: PopupState,
  image: ExtractedImage,
): Promise<string> {
  const cached = state.previewUrlCache.get(image.originalUrl);
  if (cached) return cached;

  let previewSrc = image.originalUrl;
  if (image.originalUrl.startsWith("blob:")) {
    const result = await fetchImageCached(state, image);
    const mime = result.contentType?.split(";")[0]?.trim() || "image/png";
    const copy = new Uint8Array(result.bytes.byteLength);
    copy.set(result.bytes);
    previewSrc = URL.createObjectURL(new Blob([copy], { type: mime }));
    state.previewObjectUrls.push(previewSrc);
  }
  state.previewUrlCache.set(image.originalUrl, previewSrc);
  return previewSrc;
}

export function getEffectiveEpisodeMap(state: PopupState): Map<number, string> {
  return computeEpisodeAssignments({
    images: state.lastScan?.images ?? [],
    selectedIndices: state.selectedIndices,
    shots: getActiveSlotOptions(state),
    strategy: state.prefs.fillStrategy,
    startShotKey: state.prefs.startShotKey,
    overrides: state.shotOverrides,
  });
}

export function getEffectiveCharacterMap(
  state: PopupState,
): Map<number, CharacterSlotRole> {
  return computeCharacterAssignments({
    images: state.lastScan?.images ?? [],
    selectedIndices: state.selectedIndices,
  });
}

export function getTargetValueForImage(
  state: PopupState,
  imageIndex: number,
): string {
  return getEffectiveEpisodeMap(state).get(imageIndex) ?? CANVAS_ONLY_KEY;
}
