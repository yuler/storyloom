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

export type CharacterImageKind = "real" | "portrait" | "avatar";

export type ProjectAssetKind = "scene" | "prop" | "element";

export interface StoryloomProjectAsset {
  id: string;
  projectId: string;
  kind: ProjectAssetKind;
  name: string;
  description?: string;
  images?: Array<{ id: string; isDefault?: boolean; assetUrl?: string }>;
}

export type FrameAnchorRole = "first" | "middle" | "last";

export type EpisodeFillStrategy = "skip_filled" | "overwrite_from";

export interface StoryloomCharacter {
  id: string;
  name: string;
  summary?: string;
  images?: Array<{ id: string; kind: string }>;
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
  cast?: Array<{ characterId: string; portraitImageId?: string | null }>;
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
      data?: Record<string, unknown>;
    }>;
  };
  storyboard?: {
    shots?: Array<{
      id: string;
      order: number;
      title: string;
      mode?: string;
      imageAssetId?: string | null;
      keyframes?: Array<{
        role: FrameAnchorRole;
        position?: number;
        assetId?: string | null;
      }>;
      syncedShotId?: string | null;
    }>;
  } | null;
  shots?: Array<{
    id: string;
    name: string;
    mode?: string;
    keyframePrompts?: Array<{
      role: FrameAnchorRole;
      position?: number;
      prompt?: string;
    }>;
    sortOrder?: number;
  }>;
}

export interface EpisodeShotOption {
  /** Stable key for dropdown value (`sb:<id>`, `sht:<id>`, or with `::<role>`) */
  key: string;
  order: number;
  label: string;
  storyboardShotId?: string;
  shotId?: string;
  projectAssetId?: string;
  frameRole?: FrameAnchorRole;
  framePosition?: number;
  hasImage: boolean;
}

export type UploadItemTarget =
  | {
      mode: "character";
      characterId: string;
      kind: CharacterImageKind;
      /** Clear existing images of this kind before uploading (first item of each kind in a batch). */
      replace?: boolean;
    }
  | {
      mode: "project_asset";
      projectAssetId: string;
    }
  | {
      mode: "episode";
      episodeId: string;
      storyboardShotId?: string;
      shotId?: string;
      frameRole?: FrameAnchorRole;
      framePosition?: number;
    };

export type TargetMode = "project" | "project_assets" | "character";

export interface PopupPreferences {
  apiUrl: string;
  targetMode: TargetMode;
  characterId: string;
  projectId: string;
  episodeId: string;
  assetEpisodeFilter?: string;
  fillStrategy: EpisodeFillStrategy;
  startShotKey: string;
}
