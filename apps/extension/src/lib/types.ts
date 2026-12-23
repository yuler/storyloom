export interface ExtractedImage {
  /** 1-based sequence number in DOM response order */
  index: number;
  /** Original src attribute observed on the page */
  originalUrl: string;
  /** Upgraded full-resolution candidate URL (may equal originalUrl) */
  fullResUrl: string;
  /** Optional alt text from the image element */
  alt: string;
}

export interface ScanResult {
  extractorVersion?: number;
  chatTitle: string;
  chatId: string;
  pageUrl: string;
  images: ExtractedImage[];
}

export type ExtensionMessage =
  | { type: "SCAN_GEMINI_IMAGES_V2" }
  | { type: "FETCH_BLOB_IMAGE"; url: string };

export interface FetchBlobResponse {
  ok: boolean;
  contentType?: string;
  base64?: string;
  error?: string;
}

export type CharacterImageKind = "portrait" | "avatar" | "real";

export type EpisodeFillStrategy = "skip_filled" | "overwrite_from";

export interface StoryloomCharacter {
  id: string;
  name: string;
  summary?: string;
}

export interface StoryloomEpisodeSummary {
  id: string;
  name: string;
  archivedAt?: string | null;
}

export interface StoryloomProject {
  id: string;
  name: string;
  archivedAt?: string | null;
  episodes?: StoryloomEpisodeSummary[];
}

export interface StoryloomEpisodeDetail {
  id: string;
  name: string;
  canvas?: {
    nodes?: Array<{
      id: string;
      type: string;
      data?: Record<string, unknown>;
    }>;
    edges?: Array<{
      source: string;
      target: string;
    }>;
  };
  storyboard?: {
    shots?: Array<{
      id: string;
      order: number;
      title: string;
      imageAssetId?: string | null;
      syncedShotId?: string | null;
    }>;
  } | null;
  shots?: Array<{
    id: string;
    name: string;
    sortOrder?: number;
  }>;
}

export interface EpisodeShotOption {
  /** Stable key for dropdown value (`sb:<id>` or `sht:<id>`) */
  key: string;
  order: number;
  label: string;
  storyboardShotId?: string;
  shotId?: string;
  hasImage: boolean;
}

export type UploadItemTarget =
  | {
      mode: "character";
      characterId: string;
      kind: CharacterImageKind;
    }
  | {
      mode: "episode";
      episodeId: string;
      storyboardShotId?: string;
      shotId?: string;
    };

export type TargetMode = "project" | "character";

export interface PopupPreferences {
  apiUrl: string;
  targetMode: TargetMode;
  characterId: string;
  characterKind: CharacterImageKind;
  projectId: string;
  episodeId: string;
  fillStrategy: EpisodeFillStrategy;
  startShotKey: string;
}
