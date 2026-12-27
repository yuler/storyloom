import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";

export const DEFAULT_CANVAS_HISTORY_LIMIT = 50;

export interface CanvasSnapshot {
  nodes: StoryFlowNode[];
  edges: Edge[];
}

export interface CanvasHistoryState {
  past: CanvasSnapshot[];
  future: CanvasSnapshot[];
}

function cloneData<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  return structuredClone(value);
}

/** Clone a canvas snapshot, stripping transient selection/dragging flags. */
export function cloneCanvasSnapshot(
  nodes: readonly StoryFlowNode[],
  edges: readonly Edge[]
): CanvasSnapshot {
  return {
    nodes: nodes.map((node) => {
      const { selected: _selected, dragging: _dragging, ...rest } = node;
      return {
        ...rest,
        position: {
          x: Math.round(node.position.x),
          y: Math.round(node.position.y),
        },
        data: cloneData(node.data),
      } as StoryFlowNode;
    }),
    edges: edges.map((edge) => {
      const { selected: _selected, ...rest } = edge;
      return {
        ...rest,
        ...(edge.data ? { data: cloneData(edge.data) } : {}),
      };
    }),
  };
}

function snapshotSignature(snapshot: CanvasSnapshot): string {
  return JSON.stringify({
    nodes: snapshot.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      data: n.data,
    })),
    edges: snapshot.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      data: e.data ?? null,
    })),
  });
}

export function canvasSnapshotsEqual(
  a: CanvasSnapshot,
  b: CanvasSnapshot
): boolean {
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) {
    return false;
  }
  return snapshotSignature(a) === snapshotSignature(b);
}

export function createCanvasHistory(): CanvasHistoryState {
  return { past: [], future: [] };
}

export function canUndoCanvas(history: CanvasHistoryState): boolean {
  return history.past.length > 0;
}

export function canRedoCanvas(history: CanvasHistoryState): boolean {
  return history.future.length > 0;
}

/**
 * Push a pre-edit snapshot onto the undo stack and clear the redo stack.
 * Consecutive identical snapshots are deduplicated.
 */
export function pushCanvasSnapshot(
  history: CanvasHistoryState,
  snapshot: CanvasSnapshot,
  limit = DEFAULT_CANVAS_HISTORY_LIMIT
): CanvasHistoryState {
  const cloned = cloneCanvasSnapshot(snapshot.nodes, snapshot.edges);
  const top = history.past[history.past.length - 1];
  if (top && canvasSnapshotsEqual(top, cloned)) {
    if (history.future.length === 0) return history;
    return { past: history.past, future: [] };
  }
  const nextPast = [...history.past, cloned];
  const boundedPast =
    limit > 0 && nextPast.length > limit ? nextPast.slice(-limit) : nextPast;
  return {
    past: boundedPast,
    future: [],
  };
}

/**
 * Pop the most recent snapshot from `past` and push `current` onto `future`.
 */
export function undoCanvasSnapshot(
  history: CanvasHistoryState,
  current: CanvasSnapshot,
  limit = DEFAULT_CANVAS_HISTORY_LIMIT
): { history: CanvasHistoryState; snapshot: CanvasSnapshot | null } {
  if (history.past.length === 0) {
    return { history, snapshot: null };
  }
  const previous = history.past[history.past.length - 1]!;
  const nextPast = history.past.slice(0, -1);
  const clonedCurrent = cloneCanvasSnapshot(current.nodes, current.edges);
  const nextFuture = [...history.future, clonedCurrent];
  const boundedFuture =
    limit > 0 && nextFuture.length > limit
      ? nextFuture.slice(-limit)
      : nextFuture;
  return {
    history: {
      past: nextPast,
      future: boundedFuture,
    },
    snapshot: cloneCanvasSnapshot(previous.nodes, previous.edges),
  };
}

/**
 * Pop the most recent snapshot from `future` and push `current` onto `past`.
 */
export function redoCanvasSnapshot(
  history: CanvasHistoryState,
  current: CanvasSnapshot,
  limit = DEFAULT_CANVAS_HISTORY_LIMIT
): { history: CanvasHistoryState; snapshot: CanvasSnapshot | null } {
  if (history.future.length === 0) {
    return { history, snapshot: null };
  }
  const next = history.future[history.future.length - 1]!;
  const nextFuture = history.future.slice(0, -1);
  const clonedCurrent = cloneCanvasSnapshot(current.nodes, current.edges);
  const nextPast = [...history.past, clonedCurrent];
  const boundedPast =
    limit > 0 && nextPast.length > limit ? nextPast.slice(-limit) : nextPast;
  return {
    history: {
      past: boundedPast,
      future: nextFuture,
    },
    snapshot: cloneCanvasSnapshot(next.nodes, next.edges),
  };
}

/**
 * Drop shot nodes whose backing shot no longer exists (e.g. after confirmed
 * shot deletion) and prune any edges connected to removed nodes.
 */
export function pruneStaleShotNodes(
  snapshot: CanvasSnapshot,
  liveShotIds: ReadonlySet<string>
): CanvasSnapshot {
  const keptNodes = snapshot.nodes.filter(
    (node) => node.type !== "shot" || liveShotIds.has(node.data.shotId)
  );
  if (keptNodes.length === snapshot.nodes.length) {
    return snapshot;
  }
  const keptIds = new Set(keptNodes.map((n) => n.id));
  const keptEdges = snapshot.edges.filter(
    (e) => keptIds.has(e.source) && keptIds.has(e.target)
  );
  return { nodes: keptNodes, edges: keptEdges };
}
