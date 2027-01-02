import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { EnqueueFilter, ShotReviewStatus } from "@storyloom/shared";
import type { BatchEnqueueOption } from "@/lib/batchEnqueue";
import type { EpisodeView } from "@/routes/routes";

export interface CommandPaletteEpisodeContext {
  projectId: string;
  episodeId: string;
  episodeName: string;
  view: EpisodeView;
  scenes: Array<{ id: string; name: string }>;
  activeSceneId: string | null;
  reviewSceneId: string | null;
  shotCount: number;
  batchEnqueueOptions: BatchEnqueueOption[];
  primaryBatchFilter: EnqueueFilter;
  switchView: (view: EpisodeView) => void;
  selectScene: (sceneId: string | null) => void;
  openStory: () => void;
  openStitch: () => void;
  enqueueBatch: (filter: EnqueueFilter) => void;
}

export interface CommandPaletteCanvasContext {
  showMap: boolean;
  locked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasArrange: boolean;
  arrangeCanvas: () => void;
  fitView: () => void;
  toggleMap: () => void;
  toggleLock: () => void;
  openInspector: () => void;
  undo: () => void;
  redo: () => void;
}

export interface CommandPaletteStoryboardContext {
  listLayout: boolean;
  shotCount: number;
  canCopyRefs: boolean;
  canCopyPrompts: boolean;
  canBackfill: boolean;
  addShot: () => void;
  toggleLayout: () => void;
  copyRefs: () => void;
  copyPrompts: () => void;
  openBackfill: () => void;
}

export interface CommandPaletteReviewContext {
  selectedShot: {
    id: string;
    name: string;
    reviewStatus: ShotReviewStatus;
  } | null;
  setReviewStatus: (status: ShotReviewStatus) => void;
  enqueueCurrentShot: () => void;
}

export interface CommandPaletteReviewStageContext {
  canPlay: boolean;
  canCompare: boolean;
  compareMode: boolean;
  togglePlay: () => void;
  toggleCompare: () => void;
}

export interface CommandPaletteContextMap {
  episode: CommandPaletteEpisodeContext;
  canvas: CommandPaletteCanvasContext;
  storyboard: CommandPaletteStoryboardContext;
  review: CommandPaletteReviewContext;
  reviewStage: CommandPaletteReviewStageContext;
}

export type CommandPaletteContextKey = keyof CommandPaletteContextMap;

export interface CommandPaletteContextSnapshot {
  episode: CommandPaletteEpisodeContext | null;
  canvas: CommandPaletteCanvasContext | null;
  storyboard: CommandPaletteStoryboardContext | null;
  review: CommandPaletteReviewContext | null;
  reviewStage: CommandPaletteReviewStageContext | null;
}

// Open state kept outside React context so toggling ⌘K never re-renders WorkspaceLayout.
let commandPaletteOpen = false;
const openListeners = new Set<() => void>();

export function getCommandPaletteOpen(): boolean {
  return commandPaletteOpen;
}

export function setCommandPaletteOpen(open: boolean): void {
  if (commandPaletteOpen === open) return;
  commandPaletteOpen = open;
  for (const listener of openListeners) listener();
}

export function toggleCommandPaletteOpen(): void {
  setCommandPaletteOpen(!commandPaletteOpen);
}

export function useCommandPaletteOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    (cb) => {
      openListeners.add(cb);
      return () => {
        openListeners.delete(cb);
      };
    },
    () => commandPaletteOpen
  );
  const setOpen = useCallback((next: boolean) => {
    setCommandPaletteOpen(next);
  }, []);
  return [open, setOpen];
}

// Layered ref-backed context getters — zero re-renders on registration/update.
const contextGetters: {
  [K in CommandPaletteContextKey]?: () => CommandPaletteContextMap[K] | null;
} = {};

export function registerCommandContext<K extends CommandPaletteContextKey>(
  key: K,
  getter: () => CommandPaletteContextMap[K] | null
): () => void {
  contextGetters[key] = getter as (typeof contextGetters)[K];
  return () => {
    if (contextGetters[key] === getter) {
      delete contextGetters[key];
    }
  };
}

export function readCommandPaletteContext(): CommandPaletteContextSnapshot {
  return {
    episode: contextGetters.episode?.() ?? null,
    canvas: contextGetters.canvas?.() ?? null,
    storyboard: contextGetters.storyboard?.() ?? null,
    review: contextGetters.review?.() ?? null,
    reviewStage: contextGetters.reviewStage?.() ?? null,
  };
}

export function useRegisterCommandContext<K extends CommandPaletteContextKey>(
  key: K,
  getter: () => CommandPaletteContextMap[K] | null,
  enabled = true
): void {
  const getterRef = useRef(getter);
  getterRef.current = getter;

  useEffect(() => {
    if (!enabled) return;
    return registerCommandContext(key, () => getterRef.current());
  }, [key, enabled]);
}

/** Returns true when a modal dialog OTHER than CommandPalette or ShortcutHelp is open. */
export function hasBlockingModalDialog(): boolean {
  const nodes = document.querySelectorAll(
    "[role='dialog'], [role='alertdialog'], [data-slot='dialog-content'], [data-slot='alert-dialog-content']"
  );
  for (const node of nodes) {
    if (
      node.closest("[data-command-palette-dialog='true']") ||
      node.closest("[data-shortcut-help-dialog='true']")
    ) {
      continue;
    }
    return true;
  }
  return false;
}

/** Test-only reset for isolated unit/profiler tests. */
export function resetCommandPaletteStore(): void {
  commandPaletteOpen = false;
  for (const key of Object.keys(contextGetters) as CommandPaletteContextKey[]) {
    delete contextGetters[key];
  }
}
