import type {
  EpisodeKeyframeSlot,
  ExtractedImage,
  ReferenceImageCandidate,
  StoryloomCharacter,
  StoryloomEpisodeDetail,
  StoryloomEpisodeSummary,
  StoryloomProject,
  StoryloomProjectAsset,
  TargetMode,
} from "../types.ts";
import type {
  EpisodeSetupCandidate,
  EpisodeSetupStep,
  ShotContinuityContext,
} from "../patchSetup.ts";

export interface PatchPanelContext {
  apiUrl: string;
  apiOnline: boolean;
  /** Active sub-mode inside Patch/Feed tab (defaults to "project"). */
  targetMode?: TargetMode;
  project: StoryloomProject | null;
  episodes: StoryloomEpisodeSummary[];
  episodeId: string;
  episodeDetail: StoryloomEpisodeDetail | null;
  characters: StoryloomCharacter[];
  characterId?: string;
  projectAssets: StoryloomProjectAsset[];
  chatId?: string;
  tabId?: number | null;
}

export interface PatchPanelCallbacks {
  onSelectTargetMode?: (mode: TargetMode) => void;
  onSelectEpisode: (episodeId: string) => void;
  onSelectCharacter?: (characterId: string) => void;
  onEpisodeMutated: () => Promise<void>;
  onCharacterMutated?: () => Promise<void>;
  onProjectAssetsMutated?: () => Promise<void>;
}

export interface BackfillPair {
  slot: EpisodeKeyframeSlot;
  image: ExtractedImage | null;
}

export interface PendingBackfill {
  tabId: number;
  totalInChat: number;
  pairs: BackfillPair[];
  candidates: ExtractedImage[];
}

export interface PatchPanelElements {
  root: HTMLElement;
  targetProjectBtn: HTMLButtonElement | null;
  targetAssetsBtn: HTMLButtonElement | null;
  targetCharacterBtn: HTMLButtonElement | null;
  toolbarEl: HTMLElement | null;
  episodeWrapEl: HTMLElement | null;
  episodeSelect: HTMLSelectElement;
  characterWrapEl: HTMLElement | null;
  characterSelect: HTMLSelectElement | null;
  filterAllBtn: HTMLButtonElement;
  filterQueueBtn: HTMLButtonElement;
  selectMissingBtn: HTMLButtonElement | null;
  selectAllBtn: HTMLButtonElement | null;
  clearQueueBtn: HTMLButtonElement;
  setupCardEl: HTMLElement;
  setupToggleBtn: HTMLButtonElement;
  setupBadgeEl: HTMLElement;
  setupTitleEl: HTMLElement;
  setupCaretEl: HTMLElement;
  setupBodyEl: HTMLElement;
  setupSummaryEl: HTMLElement;
  setupPickBtn: HTMLButtonElement;
  setupStepsEl: HTMLElement;
  setupInjectBtn: HTMLButtonElement;
  setupPickerModal: HTMLElement;
  setupPickerMeta: HTMLElement;
  setupPickerCloseBtn: HTMLButtonElement;
  setupPickAllBtn: HTMLButtonElement;
  setupPickNoneBtn: HTMLButtonElement;
  setupPickCharsBtn: HTMLButtonElement;
  setupPickAssetsBtn: HTMLButtonElement;
  setupPickerBody: HTMLElement;
  setupPickerPlan: HTMLElement;
  setupPickerDoneBtn: HTMLButtonElement;
  frameListEl: HTMLElement;
  modeSingleBtn: HTMLButtonElement;
  modeBatchBtn: HTMLButtonElement;
  activeLabelEl: HTMLElement;
  batchWarnEl: HTMLElement;
  refsToggleBtn: HTMLButtonElement;
  refsTitleEl: HTMLElement;
  refsWrapEl: HTMLElement;
  refsMoreBtn: HTMLButtonElement;
  refineInput: HTMLTextAreaElement;
  statusEl: HTMLElement;
  injectBtn: HTMLButtonElement;
  grabBtn: HTMLButtonElement;
  autoRowEl: HTMLElement;
  autoBtn: HTMLButtonElement;
  stopBtn: HTMLButtonElement;
  previewModal: HTMLElement;
  previewTitle: HTMLElement;
  previewQueueBtn: HTMLButtonElement;
  previewCloseBtn: HTMLButtonElement;
  previewPrevBtn: HTMLButtonElement;
  previewNextBtn: HTMLButtonElement;
  previewImg: HTMLImageElement;
  previewEmpty: HTMLElement;
  previewPrompt: HTMLElement;
  backfillModal: HTMLElement;
  backfillMeta: HTMLElement;
  backfillWarn: HTMLElement;
  backfillList: HTMLElement;
  backfillCancelBtn: HTMLButtonElement;
  backfillConfirmBtn: HTMLButtonElement;
}

export function getPatchPanelElements(): PatchPanelElements {
  return {
    root: document.getElementById("patch-view") as HTMLElement,
    targetProjectBtn: document.getElementById(
      "patch-target-project",
    ) as HTMLButtonElement | null,
    targetAssetsBtn: document.getElementById(
      "patch-target-assets",
    ) as HTMLButtonElement | null,
    targetCharacterBtn: document.getElementById(
      "patch-target-character",
    ) as HTMLButtonElement | null,
    toolbarEl: document.getElementById("patch-toolbar") as HTMLElement | null,
    episodeWrapEl: document.getElementById("patch-episode-wrap") as HTMLElement | null,
    episodeSelect: document.getElementById("patch-episode-select") as HTMLSelectElement,
    characterWrapEl: document.getElementById(
      "patch-character-wrap",
    ) as HTMLElement | null,
    characterSelect: document.getElementById(
      "patch-character-select",
    ) as HTMLSelectElement | null,
    filterAllBtn: document.getElementById("patch-filter-all") as HTMLButtonElement,
    filterQueueBtn: document.getElementById("patch-filter-queue") as HTMLButtonElement,
    selectMissingBtn: document.getElementById(
      "patch-select-missing",
    ) as HTMLButtonElement | null,
    selectAllBtn: document.getElementById(
      "patch-select-all",
    ) as HTMLButtonElement | null,
    clearQueueBtn: document.getElementById("patch-clear-queue") as HTMLButtonElement,
    setupCardEl: document.getElementById("patch-setup-card") as HTMLElement,
    setupToggleBtn: document.getElementById("patch-setup-toggle") as HTMLButtonElement,
    setupBadgeEl: document.getElementById("patch-setup-badge") as HTMLElement,
    setupTitleEl: document.getElementById("patch-setup-title") as HTMLElement,
    setupCaretEl: document.getElementById("patch-setup-caret") as HTMLElement,
    setupBodyEl: document.getElementById("patch-setup-body") as HTMLElement,
    setupSummaryEl: document.getElementById("patch-setup-summary") as HTMLElement,
    setupPickBtn: document.getElementById("patch-setup-pick-btn") as HTMLButtonElement,
    setupStepsEl: document.getElementById("patch-setup-steps") as HTMLElement,
    setupInjectBtn: document.getElementById("patch-setup-inject-btn") as HTMLButtonElement,
    setupPickerModal: document.getElementById("patch-setup-picker-modal") as HTMLElement,
    setupPickerMeta: document.getElementById("patch-setup-picker-meta") as HTMLElement,
    setupPickerCloseBtn: document.getElementById("patch-setup-picker-close") as HTMLButtonElement,
    setupPickAllBtn: document.getElementById("patch-setup-pick-all") as HTMLButtonElement,
    setupPickNoneBtn: document.getElementById("patch-setup-pick-none") as HTMLButtonElement,
    setupPickCharsBtn: document.getElementById("patch-setup-pick-chars") as HTMLButtonElement,
    setupPickAssetsBtn: document.getElementById("patch-setup-pick-assets") as HTMLButtonElement,
    setupPickerBody: document.getElementById("patch-setup-picker-body") as HTMLElement,
    setupPickerPlan: document.getElementById("patch-setup-picker-plan") as HTMLElement,
    setupPickerDoneBtn: document.getElementById("patch-setup-picker-done") as HTMLButtonElement,
    frameListEl: document.getElementById("patch-frame-list") as HTMLElement,
    modeSingleBtn: document.getElementById("patch-mode-single") as HTMLButtonElement,
    modeBatchBtn: document.getElementById("patch-mode-batch") as HTMLButtonElement,
    activeLabelEl: document.getElementById("patch-active-label") as HTMLElement,
    batchWarnEl: document.getElementById("patch-batch-warn") as HTMLElement,
    refsToggleBtn: document.getElementById("patch-refs-toggle") as HTMLButtonElement,
    refsTitleEl: document.getElementById("patch-refs-title") as HTMLElement,
    refsWrapEl: document.getElementById("patch-refs-list") as HTMLElement,
    refsMoreBtn: document.getElementById("patch-refs-more") as HTMLButtonElement,
    refineInput: document.getElementById("patch-refine-input") as HTMLTextAreaElement,
    statusEl: document.getElementById("patch-status") as HTMLElement,
    injectBtn: document.getElementById("patch-inject-btn") as HTMLButtonElement,
    grabBtn: document.getElementById("patch-grab-btn") as HTMLButtonElement,
    autoRowEl: document.getElementById("patch-auto-row") as HTMLElement,
    autoBtn: document.getElementById("patch-auto-btn") as HTMLButtonElement,
    stopBtn: document.getElementById("patch-stop-btn") as HTMLButtonElement,
    previewModal: document.getElementById("patch-preview-modal") as HTMLElement,
    previewTitle: document.getElementById("patch-preview-title") as HTMLElement,
    previewQueueBtn: document.getElementById("patch-preview-queue-btn") as HTMLButtonElement,
    previewCloseBtn: document.getElementById("patch-preview-close") as HTMLButtonElement,
    previewPrevBtn: document.getElementById("patch-preview-prev") as HTMLButtonElement,
    previewNextBtn: document.getElementById("patch-preview-next") as HTMLButtonElement,
    previewImg: document.getElementById("patch-preview-img") as HTMLImageElement,
    previewEmpty: document.getElementById("patch-preview-empty") as HTMLElement,
    previewPrompt: document.getElementById("patch-preview-prompt") as HTMLElement,
    backfillModal: document.getElementById("patch-backfill-modal") as HTMLElement,
    backfillMeta: document.getElementById("patch-backfill-meta") as HTMLElement,
    backfillWarn: document.getElementById("patch-backfill-warn") as HTMLElement,
    backfillList: document.getElementById("patch-backfill-list") as HTMLElement,
    backfillCancelBtn: document.getElementById("patch-backfill-cancel") as HTMLButtonElement,
    backfillConfirmBtn: document.getElementById("patch-backfill-confirm") as HTMLButtonElement,
  };
}

export interface PatchPanelState {
  ctx: PatchPanelContext;
  sceneId: string;
  slots: EpisodeKeyframeSlot[];
  queueKeys: Set<string>;
  activeKey: string;
  lastAnchorKey: string | null;
  filterMode: "all" | "queue";
  feedMode: "single" | "batch";
  setupFed: boolean;
  setupExpanded: boolean;
  setupRefOverrides: Map<string, boolean>;
  setupCompletedSignatures: Set<string>;
  setupActiveStepIndex: number;
  setupPickerOpen: boolean;
  refsExpanded: boolean;
  showSecondaryRefs: boolean;
  refOverrides: Map<string, boolean>;
  previewIndex: number;
  isBusy: boolean;
  autoLoopAbort: AbortController | null;
  baselineImageKeys: Set<string> | null;
  pendingBackfill: PendingBackfill | null;
  previewBlobUrls: string[];
}

export interface ResolvedRefs {
  all: ReferenceImageCandidate[];
  selected: ReferenceImageCandidate[];
  hasSecondary: boolean;
}

export interface ResolvedSetupRefs {
  all: EpisodeSetupCandidate[];
  selected: EpisodeSetupCandidate[];
}

export interface PatchPanelHelpers {
  setStatus: (message: string, tone?: "normal" | "success" | "error") => void;
  getTargetMode: () => TargetMode;
  onSelectScene?: (sceneId: string) => void;
  getScopeKey: () => string;
  getActiveCharacter: () => StoryloomCharacter | null;
  getActiveSlot: () => EpisodeKeyframeSlot | null;
  getTargetSlots: () => EpisodeKeyframeSlot[];
  getResolvedSetupRefs: () => ResolvedSetupRefs;
  getSetupSteps: () => EpisodeSetupStep[];
  syncSetupSelectionChanged: () => void;
  openSetupPicker: () => void;
  closeSetupPicker: () => void;
  getContinuityMap: () => Map<string, ShotContinuityContext>;
  getResolvedRefsForSlots: (
    targetSlots: readonly EpisodeKeyframeSlot[],
    extra?: { freshRealPhotoUrl?: string },
  ) => ResolvedRefs;
  getResolvedRefs: () => ResolvedRefs;
  buildPromptForSlots: (
    slots: readonly EpisodeKeyframeSlot[],
    selectedRefs: readonly ReferenceImageCandidate[],
    refineNote: string,
  ) => string;
  persistQueue: () => Promise<void>;
  notifyMutated: () => Promise<void>;
  revokeBackfillBlobs: () => void;
  openPreview: (index: number) => void;
  closePreview: () => void;
  closeBackfillModal: () => void;
  renderAll: () => void;
  renderSetupCard: () => void;
  renderSetupPicker: () => void;
  renderFrameList: () => void;
  renderComposer: () => void;
}
