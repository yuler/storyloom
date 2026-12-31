import type {
  CanvasEdge,
  CanvasNode,
  Character,
  CharacterImage,
  CharacterImageKind,
  FrameAnchorRole,
  Project,
  ProjectAsset,
  ProjectAssetImage,
  ProjectAssetKind,
  ProjectCastMember,
  ShotKeyframePrompt,
  StoryboardShotKeyframe,
  StoryboardShotPlan,
} from "@storyloom/shared";

export type { CharacterImageKind, FrameAnchorRole, ProjectAssetKind };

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

export interface PersistedEpisodeSetup {
  fedAt: number;
  refCount: number;
  completedStepSignatures?: string[];
  allDone?: boolean;
  tabId?: number;
  chatId?: string;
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

export type EpisodeFillStrategy = "skip_filled" | "overwrite_from";

export type StoryloomProjectAssetImage = Pick<ProjectAssetImage, "id"> &
  Partial<Pick<ProjectAssetImage, "isDefault" | "assetUrl">>;

export type StoryloomProjectAsset = Pick<
  ProjectAsset,
  "id" | "projectId" | "kind" | "name"
> &
  Partial<Pick<ProjectAsset, "description" | "imagePrompt">> & {
    images?: StoryloomProjectAssetImage[];
  };

export type StoryloomCharacterImage = Pick<CharacterImage, "id"> & {
  kind: CharacterImageKind | string;
} & Partial<Pick<CharacterImage, "label" | "isDefault" | "assetId" | "assetUrl">>;

export type StoryloomCharacter = Pick<Character, "id" | "name"> &
  Partial<Pick<Character, "summary" | "description" | "geminiPrompts">> & {
    images?: StoryloomCharacterImage[];
  };

export interface StoryloomEpisodeSummary {
  id: string;
  name: string;
  archivedAt?: string | null;
}

export type StoryloomProject = Pick<Project, "id" | "name" | "archivedAt"> & {
  stylePrefix?: string;
  styleSuffix?: string;
  defaults?: { width?: number | null; height?: number | null };
  episodes?: StoryloomEpisodeSummary[];
  cast?: Array<Pick<ProjectCastMember, "characterId" | "portraitImageId">>;
};

export type StoryloomStoryboardShot = Pick<
  StoryboardShotPlan,
  "id" | "order" | "title"
> &
  Partial<
    Pick<
      StoryboardShotPlan,
      | "characterIds"
      | "projectAssetIds"
      | "imagePrompt"
      | "imageAssetId"
      | "imageAssetUrl"
      | "syncedShotId"
      | "continueFromPrev"
    >
  > & {
    mode?: string;
    keyframes?: Array<
      Pick<StoryboardShotKeyframe, "role"> &
        Partial<
          Pick<StoryboardShotKeyframe, "position" | "prompt" | "assetId" | "assetUrl">
        >
    >;
  };

export interface StoryloomSceneSummary {
  id: string;
  sortOrder?: number;
  title: string;
  location?: string;
  canvas?: StoryloomEpisodeDetail["canvas"];
}

export interface StoryloomEpisodeDetail {
  id: string;
  name: string;
  defaults?: { width?: number | null; height?: number | null };
  canvas?: {
    nodes?: Array<
      Pick<CanvasNode, "id"> & {
        type: CanvasNode["type"] | string;
        data?: CanvasNode["data"];
      }
    >;
    edges?: Array<Pick<CanvasEdge, "source" | "target" | "data">>;
  };
  scenes?: StoryloomSceneSummary[];
  storyboard?: {
    story?: string;
    styleHint?: string;
    characterIds?: string[];
    projectAssetIds?: string[];
    shots?: StoryloomStoryboardShot[];
  } | null;
  shots?: Array<{
    id: string;
    sceneId?: string | null;
    name: string;
    mode?: string;
    continueFromPrev?: boolean;
    imagePrompt?: string;
    projectAssetIds?: string[];
    keyframePrompts?: Array<
      Pick<ShotKeyframePrompt, "role"> &
        Partial<Pick<ShotKeyframePrompt, "position" | "prompt">>
    >;
    sortOrder?: number;
  }>;
}

export type PatchSlotKind = "episode" | "project_asset" | "character";

export interface EpisodeKeyframeSlot extends EpisodeShotOption {
  /** Distinguishes episode keyframe slots from project asset and character slots. */
  slotKind?: PatchSlotKind;
  /** Optional scene ID for multi-scene episodes */
  sceneId?: string;
  /** Base shot identifier used to link first/middle/last frames of the same shot */
  shotGroupKey: string;
  prompt: string;
  assetUrl?: string;
  firstFrameAssetUrl?: string;
  firstFrameLabel?: string;
  /** Shot group key whose frame anchors this slot (defaults to shotGroupKey; prev shot for chained long takes). */
  anchorShotGroupKey?: string;
  characterIds: string[];
  projectAssetIds: string[];
  /** Project asset metadata when slotKind === "project_asset" */
  assetKind?: ProjectAssetKind;
  assetDescription?: string;
  /** Character metadata when slotKind === "character" */
  characterId?: string;
  characterImageKind?: CharacterImageKind;
  /** Existing character_images.id for single-slot replacement */
  characterImageId?: string;
  /** Canonical label to assign when uploading this character slot (e.g. preset style name) */
  characterSlotLabel?: string;
  /** 0-based order within same characterImageKind (0 = primary front real photo, etc.) */
  characterSlotOrder?: number;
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
