import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  readImageEdgeAnchor,
  type Character,
  type GenerationView,
  type QueueSnapshot,
  type Shot,
  type ShotReviewStatus,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { useQueueSnapshot } from "@/hooks/useQueue";
import {
  resolveImageNodeAutoHandoff,
  type AutoHandoffInfo,
} from "@/lib/autoHandoff";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import type { StoryFlowNode } from "@/types/canvas";

export type CanvasReviewFilter = "all" | "unreviewed" | "needs_rerun" | "not_ok";

export function matchesCanvasReviewFilter(
  status: ShotReviewStatus | undefined,
  filter: CanvasReviewFilter
): boolean {
  const s = status ?? "unreviewed";
  if (filter === "all") return true;
  if (filter === "not_ok") return s !== "ok";
  return s === filter;
}

export interface CanvasContextValue {
  charactersById: Map<string, Character>;
  shotsById: Map<string, Shot>;
  nodes: StoryFlowNode[];
  edges: Edge[];
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  updateShotPrompt: (shotId: string, prompt: string) => void;
  updateShotSubtitle: (shotId: string, subtitle: string) => void;
  updateShotReview: (
    shotId: string,
    patch: { reviewStatus?: ShotReviewStatus; reviewNote?: string; touchReview?: boolean }
  ) => void;
  generationsByShotId: Map<string, GenerationView[]>;
  /** Queue a generation for these shots (does not start the run). */
  enqueueShots: (shotIds: string[]) => void;
  highlightedNodeId: string | null;
  /**
   * Node shown in the inspector. Nodes treat it as selected too, since React
   * Flow selection is disabled while the canvas is locked.
   */
  selectedNodeId: string | null;
  /** Optional canvas highlight filter by shot review status. */
  reviewFilter: CanvasReviewFilter;
  /** Episode-resolved video defaults (dimensions, fps, frame count). */
  videoDefaults: { width: number; height: number; fps: number; length: number };
  /** Project cast + episode storyboard styling for default character portraits. */
  characterRefsContext?: ResolveNodeImagesContext;
}

export interface VideoNodeMeta {
  shotId?: string;
  posterUrl?: string;
}

interface CanvasStore {
  getState: () => CanvasContextValue;
  subscribe: (listener: () => void) => () => void;
  setState: (next: CanvasContextValue) => void;
}

function createCanvasStore(initial: CanvasContextValue): CanvasStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState: (next) => {
      state = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

const CanvasStoreContext = createContext<CanvasStore | null>(null);

export function CanvasProvider({
  value,
  children,
}: {
  value: CanvasContextValue;
  children: ReactNode;
}) {
  const storeRef = useRef<CanvasStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createCanvasStore(value);
  }

  useEffect(() => {
    storeRef.current?.setState(value);
  }, [value]);

  return (
    <CanvasStoreContext.Provider value={storeRef.current}>
      {children}
    </CanvasStoreContext.Provider>
  );
}

function useCanvasStore(): CanvasStore {
  const store = useContext(CanvasStoreContext);
  if (!store) {
    throw new Error("Canvas hooks must be used inside CanvasProvider");
  }
  return store;
}

function useCanvasSelector<T>(selector: (state: CanvasContextValue) => T): T {
  const store = useCanvasStore();
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState())
  );
}

export function useIsNodeSelected(nodeId: string): boolean {
  return useCanvasSelector((s) => s.selectedNodeId === nodeId);
}

export function useIsNodeHighlighted(nodeId: string): boolean {
  return useCanvasSelector((s) => s.highlightedNodeId === nodeId);
}

export interface MirrorLinkState {
  sourceAssetUrl?: string;
  sourceLabel?: string;
  /** True when this image node participates in a mirror link (either source or mirror). */
  isLinked: boolean;
  /** True when a mirror peer (source or sibling/child mirror) is currently selected or highlighted. */
  isPeerActive: boolean;
}

function resolveMirrorLinkState(
  state: CanvasContextValue,
  nodeId: string,
  mirrorOfNodeId?: string
): MirrorLinkState {
  let sourceAssetUrl: string | undefined;
  let sourceLabel: string | undefined;
  let hasMirrors = false;

  if (mirrorOfNodeId) {
    const src = state.nodes.find(
      (n) => n.type === "image" && n.id === mirrorOfNodeId
    );
    if (src && src.type === "image") {
      sourceAssetUrl = src.data.assetUrl;
      sourceLabel = src.data.label;
    }
  } else {
    hasMirrors = state.nodes.some(
      (n) => n.type === "image" && n.data.mirrorOfNodeId === nodeId
    );
  }

  const isLinked = Boolean(mirrorOfNodeId) || hasMirrors;
  let isPeerActive = false;

  if (isLinked) {
    const myRoot = mirrorOfNodeId || nodeId;
    const activeIds = [state.selectedNodeId, state.highlightedNodeId];
    for (const activeId of activeIds) {
      if (!activeId || activeId === nodeId) continue;
      const activeNode = state.nodes.find((n) => n.id === activeId);
      if (!activeNode || activeNode.type !== "image") continue;
      const activeRoot = activeNode.data.mirrorOfNodeId || activeNode.id;
      if (activeRoot === myRoot) {
        isPeerActive = true;
        break;
      }
    }
  }

  return { sourceAssetUrl, sourceLabel, isLinked, isPeerActive };
}

export function useMirrorLinkState(
  nodeId: string,
  mirrorOfNodeId?: string
): MirrorLinkState {
  const store = useCanvasStore();
  const prevRef = useRef<MirrorLinkState>({
    isLinked: Boolean(mirrorOfNodeId),
    isPeerActive: false,
  });
  return useSyncExternalStore(
    store.subscribe,
    () => {
      const next = resolveMirrorLinkState(
        store.getState(),
        nodeId,
        mirrorOfNodeId
      );
      if (
        prevRef.current.sourceAssetUrl === next.sourceAssetUrl &&
        prevRef.current.sourceLabel === next.sourceLabel &&
        prevRef.current.isLinked === next.isLinked &&
        prevRef.current.isPeerActive === next.isPeerActive
      ) {
        return prevRef.current;
      }
      prevRef.current = next;
      return next;
    },
    () => prevRef.current
  );
}

function autoHandoffEqual(
  a: AutoHandoffInfo | null,
  b: AutoHandoffInfo | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.targetShotId === b.targetShotId &&
    a.targetShotName === b.targetShotName &&
    a.prevShotId === b.prevShotId &&
    a.prevShotName === b.prevShotName &&
    a.prevHasVideo === b.prevHasVideo &&
    a.state === b.state
  );
}

/**
 * Derive auto-handoff state for an ImageNode connected as the first frame of a
 * chained long-take (`continueFromPrev`) shot without re-rendering on pan/zoom.
 */
export function useAutoHandoffState(nodeId: string): AutoHandoffInfo | null {
  const store = useCanvasStore();
  const prevRef = useRef<AutoHandoffInfo | null>(null);
  return useSyncExternalStore(
    store.subscribe,
    () => {
      const state = store.getState();
      const node = state.nodes.find((n) => n.id === nodeId);
      const next =
        node && node.type === "image"
          ? resolveImageNodeAutoHandoff({
              node,
              nodes: state.nodes,
              edges: state.edges,
              shotsById: state.shotsById,
              generationsByShotId: state.generationsByShotId,
            })
          : null;
      if (autoHandoffEqual(prevRef.current, next)) {
        return prevRef.current;
      }
      prevRef.current = next;
      return next;
    },
    () => prevRef.current
  );
}

export function useCanvasCharacter(characterId: string): Character | undefined {
  return useCanvasSelector((s) => s.charactersById.get(characterId));
}

export function useCanvasShot(shotId: string): Shot | undefined {
  return useCanvasSelector((s) => s.shotsById.get(shotId));
}

export function useCanvasGenerations(
  shotId: string | undefined
): GenerationView[] | undefined {
  return useCanvasSelector((s) =>
    shotId ? s.generationsByShotId.get(shotId) : undefined
  );
}

/** Subscribe to live queue snapshots only when the node actually displays queue status. */
export function useCanvasQueue(enabled: boolean): QueueSnapshot | undefined {
  return useQueueSnapshot(enabled);
}

export function useCanvasVideoDefaults(): {
  width: number;
  height: number;
  fps: number;
  length: number;
} {
  return useCanvasSelector((s) => s.videoDefaults);
}

export function useCanvasCharacterRefsContext():
  | ResolveNodeImagesContext
  | undefined {
  return useCanvasSelector((s) => s.characterRefsContext);
}

export function useCanvasReviewFilter(): CanvasReviewFilter {
  return useCanvasSelector((s) => s.reviewFilter);
}

export function useCanvasActions(): {
  updateNodeData: CanvasContextValue["updateNodeData"];
  updateShotPrompt: CanvasContextValue["updateShotPrompt"];
  updateShotSubtitle: CanvasContextValue["updateShotSubtitle"];
  updateShotReview: CanvasContextValue["updateShotReview"];
  enqueueShots: CanvasContextValue["enqueueShots"];
} {
  const store = useCanvasStore();
  const actionsRef = useRef<{
    updateNodeData: CanvasContextValue["updateNodeData"];
    updateShotPrompt: CanvasContextValue["updateShotPrompt"];
    updateShotSubtitle: CanvasContextValue["updateShotSubtitle"];
    updateShotReview: CanvasContextValue["updateShotReview"];
    enqueueShots: CanvasContextValue["enqueueShots"];
  } | null>(null);
  if (!actionsRef.current) {
    actionsRef.current = {
      updateNodeData: (nodeId, patch) =>
        store.getState().updateNodeData(nodeId, patch),
      updateShotPrompt: (shotId, prompt) =>
        store.getState().updateShotPrompt(shotId, prompt),
      updateShotSubtitle: (shotId, subtitle) =>
        store.getState().updateShotSubtitle(shotId, subtitle),
      updateShotReview: (shotId, patch) =>
        store.getState().updateShotReview(shotId, patch),
      enqueueShots: (shotIds) => store.getState().enqueueShots(shotIds),
    };
  }
  return actionsRef.current;
}

function resolveVideoMeta(
  state: CanvasContextValue,
  videoNodeId: string
): VideoNodeMeta {
  const incomingEdge = state.edges.find((e) => e.target === videoNodeId);
  if (!incomingEdge) return {};
  const shotNode = state.nodes.find((n) => n.id === incomingEdge.source);
  if (!shotNode || shotNode.type !== "shot") return {};

  const shotId = shotNode.data.shotId;
  let firstFrameUrl: string | undefined;
  let fallbackUrl: string | undefined;

  for (const edge of state.edges) {
    if (edge.target !== shotNode.id) continue;
    const src = state.nodes.find((n) => n.id === edge.source);
    if (!src || src.type !== "image") continue;
    const mirrorSrc = src.data.mirrorOfNodeId
      ? state.nodes.find(
          (n) => n.type === "image" && n.id === src.data.mirrorOfNodeId
        )
      : undefined;
    const assetUrl =
      src.data.assetUrl ??
      (mirrorSrc?.type === "image" ? mirrorSrc.data.assetUrl : undefined);
    if (!assetUrl) continue;
    const anchor = readImageEdgeAnchor(
      edge.data as Record<string, unknown> | undefined
    );
    if (anchor.role === "first") {
      firstFrameUrl = assetUrl;
      break;
    }
    if (!fallbackUrl) {
      fallbackUrl = assetUrl;
    }
  }

  return {
    shotId,
    posterUrl: firstFrameUrl ?? fallbackUrl,
  };
}

/**
 * Resolve upstream shot ID and first-frame poster URL for a VideoNode without
 * re-rendering on pan/zoom or unrelated node position changes.
 */
export function useCanvasVideoMeta(videoNodeId: string): VideoNodeMeta {
  const store = useCanvasStore();
  const prevRef = useRef<VideoNodeMeta>({});
  return useSyncExternalStore(
    store.subscribe,
    () => {
      const next = resolveVideoMeta(store.getState(), videoNodeId);
      if (
        prevRef.current.shotId === next.shotId &&
        prevRef.current.posterUrl === next.posterUrl
      ) {
        return prevRef.current;
      }
      prevRef.current = next;
      return next;
    },
    () => prevRef.current
  );
}
