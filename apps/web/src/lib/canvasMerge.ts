import {
  clampMiddleFramePosition,
  formatFrameAnchorLabel,
  readImageEdgeAnchor,
  type CanvasData,
  type FrameAnchorRole,
} from "@storyloom/shared";
import { addEdge, type Connection, type Edge, type Viewport } from "@xyflow/react";
import type { EpisodeDetail } from "@/lib/api";
import type { StoryFlowNode } from "@/types/canvas";

export function hydrateEpisodeCanvas(episode: EpisodeDetail): {
  nodes: StoryFlowNode[];
  edges: Edge[];
} {
  return {
    nodes: episode.canvas.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: n.data,
    })) as StoryFlowNode[],
    edges: episode.canvas.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? undefined,
      targetHandle: e.targetHandle ?? undefined,
      data: e.data,
    })),
  };
}

export function buildConnectedEdges(
  connection: Connection,
  nodes: StoryFlowNode[],
  edges: Edge[]
): Edge[] {
  const src = nodes.find((n) => n.id === connection.source);
  const dst = nodes.find((n) => n.id === connection.target);
  let data: Record<string, unknown> | undefined;
  if (src?.type === "image" && dst?.type === "shot") {
    const existingRoles = new Set(
      edges
        .filter((e) => {
          if (e.target !== dst.id) return false;
          const s = nodes.find((n) => n.id === e.source);
          return s?.type === "image";
        })
        .map((e) =>
          readImageEdgeAnchor(e.data as Record<string, unknown> | undefined).role
        )
    );
    if (!existingRoles.has("first")) {
      data = { frameRole: "first" };
    } else if (!existingRoles.has("last")) {
      data = { frameRole: "last" };
    } else {
      data = { frameRole: "middle", framePosition: 50 };
    }
  }
  return decorateEdges(
    addEdge({ ...connection, animated: false, ...(data ? { data } : {}) }, edges),
    nodes
  );
}

export function applyEdgeFrameAnchorUpdate(
  nodes: StoryFlowNode[],
  edges: Edge[],
  edgeId: string,
  role: FrameAnchorRole,
  position?: number
): Edge[] | null {
  const targetEdge = edges.find((e) => e.id === edgeId);
  if (!targetEdge) return null;
  const nextData =
    role === "middle"
      ? {
          ...(targetEdge.data ?? {}),
          frameRole: role,
          framePosition: clampMiddleFramePosition(position, 50),
        }
      : { ...(targetEdge.data ?? {}), frameRole: role, framePosition: undefined };
  return decorateEdges(
    edges.map((edge) => {
      if (edge.id === edgeId) {
        return { ...edge, data: nextData };
      }
      if (
        (role === "first" || role === "last") &&
        edge.target === targetEdge.target
      ) {
        const src = nodes.find((n) => n.id === edge.source);
        const anchor = readImageEdgeAnchor(
          edge.data as Record<string, unknown> | undefined
        );
        if (src?.type === "image" && anchor.role === role) {
          return {
            ...edge,
            data: {
              ...(edge.data ?? {}),
              frameRole: "middle",
              framePosition: 50,
            },
          };
        }
      }
      return edge;
    }),
    nodes
  );
}

export function decorateEdges(edges: Edge[], nodes: StoryFlowNode[]): Edge[] {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  return edges.map((edge) => {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (src?.type === "image" && dst?.type === "shot") {
      const anchor = readImageEdgeAnchor(
        edge.data as Record<string, unknown> | undefined
      );
      return {
        ...edge,
        label: formatFrameAnchorLabel(anchor.role, anchor.position),
        labelStyle: { fontSize: 10, fontWeight: 500 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
      };
    }
    return edge;
  });
}

export function toCanvasPayload(
  nodes: StoryFlowNode[],
  edges: Edge[],
  viewport?: Viewport
): CanvasData {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      data: n.data,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      ...(e.data ? { data: e.data } : {}),
    })),
    ...(viewport ? { viewport } : {}),
  };
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object"
  ) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function positionsEqual(
  a: { x: number; y: number } | undefined,
  b: { x: number; y: number } | undefined
): boolean {
  if (!a || !b) return false;
  return (
    Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y)
  );
}

export interface MergeRemoteCanvasInput {
  localNodes: StoryFlowNode[];
  localEdges: Edge[];
  remoteNodes: StoryFlowNode[];
  remoteEdges: Edge[];
  /** Last server-synced canvas snapshot for 3-way conflict detection. */
  baseNodes?: StoryFlowNode[];
  baseEdges?: Edge[];
}

export interface MergeRemoteCanvasResult {
  nodes: StoryFlowNode[];
  edges: Edge[];
  changed: boolean;
}

/**
 * Merge incoming remote/SSE canvas updates into a locally dirty canvas without
 * clobbering unsaved local positions/edits or resurrecting locally deleted items.
 */
export function mergeRemoteCanvasUpdate({
  localNodes,
  localEdges,
  remoteNodes,
  remoteEdges,
  baseNodes,
  baseEdges,
}: MergeRemoteCanvasInput): MergeRemoteCanvasResult {
  const hasBase = baseNodes !== undefined && baseEdges !== undefined;
  const baseNodeById = new Map((baseNodes ?? []).map((n) => [n.id, n]));
  const baseEdgeById = new Map((baseEdges ?? []).map((e) => [e.id, e]));
  const remoteNodeById = new Map(remoteNodes.map((n) => [n.id, n]));
  const localNodeIds = new Set(localNodes.map((n) => n.id));
  const localEdgeIds = new Set(localEdges.map((e) => e.id));

  const remoteEdgeById = new Map(remoteEdges.map((e) => [e.id, e]));
  let changed = false;

  // 1. Keep local nodes (dropping ones deleted on server when unmodified locally),
  //    merging non-conflicting remote field/position updates.
  const mergedNodes: StoryFlowNode[] = [];
  for (const localNode of localNodes) {
    const remoteNode = remoteNodeById.get(localNode.id);
    const baseNode = baseNodeById.get(localNode.id);
    if (!remoteNode) {
      if (
        hasBase &&
        baseNode &&
        positionsEqual(localNode.position, baseNode.position) &&
        valuesEqual(localNode.data, baseNode.data)
      ) {
        // Unmodified locally and deleted on server -> honor remote deletion.
        localNodeIds.delete(localNode.id);
        changed = true;
        continue;
      }
      mergedNodes.push(localNode);
      continue;
    }
    if (remoteNode.type !== localNode.type) {
      mergedNodes.push(localNode);
      continue;
    }

    let nextPosition = localNode.position;
    if (
      hasBase &&
      baseNode &&
      positionsEqual(localNode.position, baseNode.position) &&
      !positionsEqual(remoteNode.position, baseNode.position)
    ) {
      nextPosition = { ...remoteNode.position };
      changed = true;
    }

    const localData = localNode.data as Record<string, unknown>;
    const remoteData = remoteNode.data as Record<string, unknown>;
    const baseData = (baseNode?.data ?? {}) as Record<string, unknown>;

    let nextData: Record<string, unknown> | null = null;
    const remoteKeys = new Set([
      ...Object.keys(remoteData),
      ...(hasBase ? Object.keys(baseData) : []),
    ]);

    for (const key of remoteKeys) {
      const localVal = localData[key];
      const remoteVal = remoteData[key];
      if (valuesEqual(localVal, remoteVal)) continue;

      if (hasBase && baseNode) {
        const baseVal = baseData[key];
        const remoteChanged = !valuesEqual(remoteVal, baseVal);
        const localChanged = !valuesEqual(localVal, baseVal);
        if (remoteChanged && !localChanged) {
          if (!nextData) nextData = { ...localData };
          if (remoteVal === undefined) {
            delete nextData[key];
          } else {
            nextData[key] = remoteVal;
          }
          changed = true;
        }
      } else if (localVal === undefined && remoteVal !== undefined) {
        // Without a base snapshot, only fill fields absent locally.
        if (!nextData) nextData = { ...localData };
        nextData[key] = remoteVal;
        changed = true;
      }
    }

    if (!nextData && nextPosition === localNode.position) {
      mergedNodes.push(localNode);
    } else {
      mergedNodes.push({
        ...localNode,
        position: nextPosition,
        data: nextData ?? localNode.data,
      } as StoryFlowNode);
    }
  }

  // 2. Append nodes newly added on the server (skipping nodes deleted locally).
  for (const remoteNode of remoteNodes) {
    if (localNodeIds.has(remoteNode.id)) continue;
    if (hasBase && baseNodeById.has(remoteNode.id)) {
      // Existed in base, removed locally -> do not resurrect.
      continue;
    }
    mergedNodes.push(remoteNode);
    localNodeIds.add(remoteNode.id);
    changed = true;
  }

  // 3. Merge edges: drop edges deleted remotely (when unmodified) or dangling, append remote-added edges.
  const mergedEdges: Edge[] = [];
  for (const localEdge of localEdges) {
    if (!localNodeIds.has(localEdge.source) || !localNodeIds.has(localEdge.target)) {
      localEdgeIds.delete(localEdge.id);
      changed = true;
      continue;
    }
    const remoteEdge = remoteEdgeById.get(localEdge.id);
    const baseEdge = baseEdgeById.get(localEdge.id);
    if (!remoteEdge && hasBase && baseEdge && valuesEqual(localEdge.data, baseEdge.data)) {
      localEdgeIds.delete(localEdge.id);
      changed = true;
      continue;
    }
    mergedEdges.push(localEdge);
  }
  for (const remoteEdge of remoteEdges) {
    if (localEdgeIds.has(remoteEdge.id)) continue;
    if (hasBase && baseEdgeById.has(remoteEdge.id)) {
      // Existed in base, removed locally -> do not resurrect.
      continue;
    }
    if (!localNodeIds.has(remoteEdge.source) || !localNodeIds.has(remoteEdge.target)) {
      continue;
    }
    mergedEdges.push(remoteEdge);
    localEdgeIds.add(remoteEdge.id);
    changed = true;
  }

  return {
    nodes: changed ? mergedNodes : localNodes,
    edges: changed ? decorateEdges(mergedEdges, mergedNodes) : localEdges,
    changed,
  };
}
