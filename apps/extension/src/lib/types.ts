export interface ExtractedImage {
  /** 1-based sequence number in DOM response order */
  index: number;
  /** Original src attribute observed on the page */
  originalUrl: string;
  /** Upgraded full-resolution candidate URL (may equal originalUrl) */
  fullResUrl: string;
  /** Optional alt text from the image element */
  alt: string;
  /** 1-based model response turn index in DOM order (when detectable) */
  turnIndex?: number;
}

export interface GeminiSelectorHealth {
  ok: boolean;
  editorFound: boolean;
  composerAreaFound: boolean;
  warnings: string[];
}

export interface ScanResult {
  extractorVersion?: number;
  chatTitle: string;
  chatId: string;
  pageUrl: string;
  images: ExtractedImage[];
  selectorHealth?: GeminiSelectorHealth;
}

export interface InjectComposerFile {
  name: string;
  mimeType: string;
  base64: string;
}

export interface InjectComposerResponse {
  ok: boolean;
  textInjected: boolean;
  filesAttached: number;
  error?: string;
}

export interface SubmitComposerResponse {
  ok: boolean;
  method?: "button" | "enter";
  error?: string;
}

export interface WaitForGeminiImageResponse {
  ok: boolean;
  images: ExtractedImage[];
  aborted?: boolean;
  timedOut?: boolean;
  error?: string;
}

export interface PersistedPatchBaseline {
  keys: string[];
  tabId?: number;
  chatId?: string;
  updatedAt: number;
}

export type ExtensionMessage =
  | { type: "SCAN_GEMINI_IMAGES_V2" }
  | { type: "FETCH_BLOB_IMAGE"; url: string }
  | {
      type: "INJECT_GEMINI_COMPOSER";
      prompt: string;
      files: InjectComposerFile[];
    }
  | { type: "SUBMIT_GEMINI_COMPOSER" }
  | {
      type: "WAIT_FOR_GEMINI_IMAGE";
      baselineKeys: string[];
      timeoutMs?: number;
    }
  | { type: "ABORT_WAIT_GEMINI_IMAGE" };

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

export interface StoryloomCharacterImage {
  id: string;
  kind: string;
  label?: string;
  isDefault?: boolean;
  assetId?: string;
  assetUrl?: string;
}

export interface StoryloomCharacter {
  id: string;
  name: string;
  summary?: string;
  images?: StoryloomCharacterImage[];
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
    characterIds?: string[];
    shots?: Array<{
      id: string;
      order: number;
      title: string;
      mode?: string;
      imagePrompt?: string;
      characterIds?: string[];
      projectAssetIds?: string[];
      imageAssetId?: string | null;
      imageAssetUrl?: string | null;
      keyframes?: Array<{
        role: FrameAnchorRole;
        position?: number;
        prompt?: string;
        assetId?: string | null;
        assetUrl?: string | null;
      }>;
      syncedShotId?: string | null;
    }>;
  } | null;
  shots?: Array<{
    id: string;
    name: string;
    mode?: string;
    imagePrompt?: string;
    projectAssetIds?: string[];
    keyframePrompts?: Array<{
      role: FrameAnchorRole;
      position?: number;
      prompt?: string;
    }>;
    sortOrder?: number;
  }>;
}

export interface EpisodeKeyframeSlot extends EpisodeShotOption {
  /** Base shot identifier used to link first/middle/last frames of the same shot */
  shotGroupKey: string;
  prompt: string;
  assetUrl?: string;
  firstFrameAssetUrl?: string;
  firstFrameLabel?: string;
  characterIds: string[];
  projectAssetIds: string[];
}

export type ReferenceImageKind =
  | "character"
  | "project_asset"
  | "first_frame"
  | "current_image";

export interface ReferenceImageCandidate {
  id: string;
  kind: ReferenceImageKind;
  label: string;
  sublabel?: string;
  assetUrl: string;
  defaultSelected: boolean;
  /** Optional grouping key (e.g. characterId) so secondary images can be collapsed */
  characterId?: string;
  isSecondary?: boolean;
}

export type TopViewTab = "patch" | "capture";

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
  topTab: TopViewTab;
  targetMode: TargetMode;
  characterId: string;
  projectId: string;
  episodeId: string;
  assetEpisodeFilter?: string;
  fillStrategy: EpisodeFillStrategy;
  startShotKey: string;
}
