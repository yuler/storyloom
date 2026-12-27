import { useCallback, useEffect, useRef, useState } from "react";
import {
  clampMiddleFramePosition,
  ensureShotKeyframePlaceholders,
  formatFrameAnchorLabel,
  readImageEdgeAnchor,
  type CanvasData,
  type FrameAnchorRole,
  type Shot,
  type ShotMode,
} from "@storyloom/shared";
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type OnEdgesChange,
  type OnNodesChange,
  type Viewport,
} from "@xyflow/react";
import {
  inferShotMode,
  isValidStoryloomConnection,
} from "@/components/canvas/canvasRules";
import { toast } from "@/components/ui/toast";
import { api, type EpisodeDetail } from "@/lib/api";
import type { StoryFlowNode } from "@/types/canvas";

export type CanvasSaveStatus = "saved" | "saving" | "dirty" | "error";

interface UseEpisodeCanvasArgs {
  episode: EpisodeDetail | null;
  shotsById: Map<string, Shot>;
  onCreateShot: (episodeId: string) => Promise<Shot>;
  onUpdateShot: (shotId: string, patch: { mode?: ShotMode }) => void;
  onDeleteShot: (shotId: string) => Promise<void>;
}

function makeNodeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function decorateEdges(edges: Edge[], nodes: StoryFlowNode[]): Edge[] {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  return edges.map((edge) => {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (src?.type === "image" && dst?.type === "shot") {
      const anchor = readImageEdgeAnchor(edge.data as Record<string, unknown> | undefined);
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

function toCanvasPayload(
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

export function useEpisodeCanvas({
  episode,
  shotsById,
  onCreateShot,
  onUpdateShot,
  onDeleteShot,
}: UseEpisodeCanvasArgs) {
  const [nodes, setNodes] = useState<StoryFlowNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [saveStatus, setSaveStatus] = useState<CanvasSaveStatus>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);

  const hydratedIdRef = useRef<string | null>(null);
  const lastLocalSaveAtRef = useRef<string | null>(null);
  const saveStatusRef = useRef(saveStatus);
  saveStatusRef.current = saveStatus;
  const viewportRef = useRef<Viewport | undefined>(undefined);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestStateRef = useRef({ nodes, edges });
  latestStateRef.current = { nodes, edges };

  useEffect(() => {
    if (!episode) {
      hydratedIdRef.current = null;
      lastLocalSaveAtRef.current = null;
      setNodes([]);
      setEdges([]);
      setSaveStatus("saved");
      setSaveError(null);
      return;
    }

    const ensured = ensureShotKeyframePlaceholders({
      shots: episode.shots,
      nodes: episode.canvas.nodes,
      edges: episode.canvas.edges,
    });
    const hydratedNodes = ensured.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: n.data,
    })) as StoryFlowNode[];
    const hydratedEdges: Edge[] = ensured.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? undefined,
      targetHandle: e.targetHandle ?? undefined,
      data: e.data,
    }));

    const liveShotIds = new Set(episode.shots.map((shot) => shot.id));
    const localHasStaleShotIds = latestStateRef.current.nodes.some(
      (node) =>
        node.type === "shot" &&
        typeof node.data.shotId === "string" &&
        node.data.shotId.length > 0 &&
        !liveShotIds.has(node.data.shotId)
    );

    const isSameEpisode = hydratedIdRef.current === episode.id;
    if (isSameEpisode && !localHasStaleShotIds) {
      // Skip re-hydration while local edits are pending or when this update came from our own save.
      if (
        saveStatusRef.current !== "saved" ||
        (lastLocalSaveAtRef.current &&
          episode.updatedAt === lastLocalSaveAtRef.current)
      ) {
        return;
      }
      const incomingPayload = toCanvasPayload(hydratedNodes, hydratedEdges);
      const incomingSig = JSON.stringify({
        nodes: incomingPayload.nodes,
        edges: incomingPayload.edges,
      });
      const currentPayload = toCanvasPayload(
        latestStateRef.current.nodes,
        latestStateRef.current.edges
      );
      const currentSig = JSON.stringify({
        nodes: currentPayload.nodes,
        edges: currentPayload.edges,
      });
      if (incomingSig === currentSig) return;
    }

    if (localHasStaleShotIds && saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    hydratedIdRef.current = episode.id;
    viewportRef.current = episode.canvas.viewport;
    setNodes(hydratedNodes);
    setEdges(decorateEdges(hydratedEdges, hydratedNodes));
    setSaveStatus("saved");
    setSaveError(null);
  }, [episode]);

  const persistCanvas = useCallback(async (epId: string) => {
    const payload = toCanvasPayload(
      latestStateRef.current.nodes,
      latestStateRef.current.edges,
      viewportRef.current
    );
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await api.episodes.saveCanvas(epId, payload);
      lastLocalSaveAtRef.current = res.updatedAt;
      setSaveStatus("saved");
      setSaveError(null);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("Failed to save canvas:", err);
      setSaveStatus("error");
      setSaveError(message);
      toast.add({
        type: "error",
        title: "画布保存失败",
        description: message,
      });
      return false;
    }
  }, []);

  const scheduleSave = useCallback(
    (nextViewport?: Viewport) => {
      const epId = hydratedIdRef.current;
      if (!epId) return;
      if (nextViewport) viewportRef.current = nextViewport;

      if (saveStatusRef.current !== "dirty") {
        setSaveStatus("dirty");
      }
      setSaveError(null);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void persistCanvas(epId);
      }, 450);
    },
    [persistCanvas]
  );

  const retrySave = useCallback(async () => {
    const epId = hydratedIdRef.current ?? episode?.id;
    if (!epId) return false;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    return persistCanvas(epId);
  }, [episode?.id, persistCanvas]);

  useEffect(() => {
    if (saveStatus === "saved") return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [saveStatus]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const syncInferredModes = useCallback(
    (nextNodes: StoryFlowNode[], nextEdges: Edge[]) => {
      for (const node of nextNodes) {
        if (node.type !== "shot") continue;
        const shot = shotsById.get(node.data.shotId);
        if (!shot || shot.modeManual) continue;
        const inferred = inferShotMode(node.id, nextNodes, nextEdges);
        if (inferred !== shot.mode) {
          onUpdateShot(shot.id, { mode: inferred });
        }
      }
    },
    [shotsById, onUpdateShot]
  );

  const onNodesChange: OnNodesChange<StoryFlowNode> = useCallback(
    (changes) => {
      const nextNodes = applyNodeChanges(changes, latestStateRef.current.nodes);
      latestStateRef.current = { ...latestStateRef.current, nodes: nextNodes };
      setNodes(nextNodes);
      const shouldPersist = changes.some((c) => {
        if (c.type === "select" || c.type === "dimensions") return false;
        if (c.type === "position" && c.dragging === true) return false;
        return true;
      });
      if (shouldPersist) {
        scheduleSave();
      }
    },
    [scheduleSave]
  );

  const onEdgesChange: OnEdgesChange = useCallback(
    (changes) => {
      const nextEdges = applyEdgeChanges(changes, latestStateRef.current.edges);
      latestStateRef.current = { ...latestStateRef.current, edges: nextEdges };
      setEdges(nextEdges);
      const shouldPersist = changes.some((c) => c.type !== "select");
      if (shouldPersist) {
        scheduleSave();
      }
    },
    [scheduleSave]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      const { nodes: curNodes, edges: curEdges } = latestStateRef.current;
      if (!isValidStoryloomConnection(connection, curNodes, curEdges)) return;
      const src = curNodes.find((n) => n.id === connection.source);
      const dst = curNodes.find((n) => n.id === connection.target);
      let data: Record<string, unknown> | undefined;
      if (src?.type === "image" && dst?.type === "shot") {
        const existingRoles = new Set(
          curEdges
            .filter((e) => {
              if (e.target !== dst.id) return false;
              const s = curNodes.find((n) => n.id === e.source);
              return s?.type === "image";
            })
            .map((e) => readImageEdgeAnchor(e.data as Record<string, unknown> | undefined).role)
        );
        if (!existingRoles.has("first")) {
          data = { frameRole: "first" };
        } else if (!existingRoles.has("last")) {
          data = { frameRole: "last" };
        } else {
          data = { frameRole: "middle", framePosition: 50 };
        }
      }
      const nextEdges = decorateEdges(
        addEdge({ ...connection, animated: false, ...(data ? { data } : {}) }, curEdges),
        curNodes
      );
      latestStateRef.current = { nodes: curNodes, edges: nextEdges };
      setEdges(nextEdges);
      scheduleSave();
      syncInferredModes(curNodes, nextEdges);
    },
    [scheduleSave, syncInferredModes]
  );

  const updateEdgeFrameAnchor = useCallback(
    (edgeId: string, role: FrameAnchorRole, position?: number) => {
      const { nodes: curNodes, edges: curEdges } = latestStateRef.current;
      const targetEdge = curEdges.find((e) => e.id === edgeId);
      if (!targetEdge) return;
      const nextData =
        role === "middle"
          ? {
              ...(targetEdge.data ?? {}),
              frameRole: role,
              framePosition: clampMiddleFramePosition(position, 50),
            }
          : { ...(targetEdge.data ?? {}), frameRole: role, framePosition: undefined };
      const nextEdges = decorateEdges(
        curEdges.map((edge) => {
          if (edge.id === edgeId) {
            return { ...edge, data: nextData };
          }
          if (
            (role === "first" || role === "last") &&
            edge.target === targetEdge.target
          ) {
            const src = curNodes.find((n) => n.id === edge.source);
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
        curNodes
      );
      latestStateRef.current = { nodes: curNodes, edges: nextEdges };
      setEdges(nextEdges);
      scheduleSave();
    },
    [scheduleSave]
  );

  const onNodesDelete = useCallback(
    (deleted: StoryFlowNode[]) => {
      const deletedIds = new Set(deleted.map((n) => n.id));
      const nextNodes = latestStateRef.current.nodes.filter(
        (n) => !deletedIds.has(n.id)
      );
      const nextEdges = latestStateRef.current.edges.filter(
        (e) => !deletedIds.has(e.source) && !deletedIds.has(e.target)
      );

      for (const node of deleted) {
        if (node.type === "shot") {
          void onDeleteShot(node.data.shotId);
        }
      }

      latestStateRef.current = { nodes: nextNodes, edges: nextEdges };
      syncInferredModes(nextNodes, nextEdges);
      scheduleSave();
    },
    [onDeleteShot, scheduleSave, syncInferredModes]
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const deletedIds = new Set(deleted.map((e) => e.id));
      const nextEdges = latestStateRef.current.edges.filter(
        (e) => !deletedIds.has(e.id)
      );
      latestStateRef.current = { ...latestStateRef.current, edges: nextEdges };
      syncInferredModes(latestStateRef.current.nodes, nextEdges);
      scheduleSave();
    },
    [scheduleSave, syncInferredModes]
  );

  const onViewportChange = useCallback(
    (viewport: Viewport) => {
      const prev = viewportRef.current;
      if (
        prev &&
        Math.round(prev.x) === Math.round(viewport.x) &&
        Math.round(prev.y) === Math.round(viewport.y) &&
        Math.abs(prev.zoom - viewport.zoom) < 0.001
      ) {
        return;
      }
      scheduleSave(viewport);
    },
    [scheduleSave]
  );

  const updateNodeData = useCallback(
    (nodeId: string, patch: Record<string, unknown>) => {
      const currentNodes = latestStateRef.current.nodes;
      const target = currentNodes.find((n) => n.id === nodeId);
      const hasAssetSync =
        target?.type === "image" &&
        ("assetId" in patch || "assetUrl" in patch || "filename" in patch);
      const mirrorRootId =
        target?.type === "image"
          ? (target.data.mirrorOfNodeId || target.id)
          : null;
      const assetSyncPatch: Record<string, unknown> = {};
      if (hasAssetSync) {
        if ("assetId" in patch) assetSyncPatch.assetId = patch.assetId;
        if ("assetUrl" in patch) assetSyncPatch.assetUrl = patch.assetUrl;
        if ("filename" in patch) assetSyncPatch.filename = patch.filename;
      }

      const nextNodes = currentNodes.map((node) => {
        if (node.id === nodeId) {
          return { ...node, data: { ...node.data, ...patch } } as StoryFlowNode;
        }
        if (
          hasAssetSync &&
          mirrorRootId &&
          node.type === "image" &&
          (node.id === mirrorRootId || node.data.mirrorOfNodeId === mirrorRootId)
        ) {
          return {
            ...node,
            data: { ...node.data, ...assetSyncPatch },
          } as StoryFlowNode;
        }
        return node;
      });
      latestStateRef.current = { ...latestStateRef.current, nodes: nextNodes };
      setNodes(nextNodes);
      scheduleSave();
    },
    [scheduleSave]
  );

  const deleteNodeById = useCallback(
    (nodeId: string) => {
      const target = latestStateRef.current.nodes.find((n) => n.id === nodeId);
      if (!target) return;
      const nextNodes = latestStateRef.current.nodes
        .filter((n) => n.id !== nodeId)
        .map((n) => {
          if (n.type === "image" && n.data.mirrorOfNodeId === nodeId) {
            return {
              ...n,
              data: {
                ...n.data,
                mirrorOfNodeId: undefined,
                mirrorOfLabel: undefined,
              },
            } as StoryFlowNode;
          }
          return n;
        });
      const nextEdges = latestStateRef.current.edges.filter(
        (e) => e.source !== nodeId && e.target !== nodeId
      );
      latestStateRef.current = { nodes: nextNodes, edges: nextEdges };
      setNodes(nextNodes);
      setEdges(nextEdges);
      if (target.type === "shot") {
        void onDeleteShot(target.data.shotId);
      }
      syncInferredModes(nextNodes, nextEdges);
      scheduleSave();
    },
    [onDeleteShot, scheduleSave, syncInferredModes]
  );

  const addShotNode = useCallback(
    async (position: { x: number; y: number }) => {
      if (!episode) return;
      const shot = await onCreateShot(episode.id);
      const newNode: StoryFlowNode = {
        id: makeNodeId("n_shot"),
        type: "shot",
        position,
        data: { shotId: shot.id },
      };
      const nextNodes = [...latestStateRef.current.nodes, newNode];
      latestStateRef.current = { ...latestStateRef.current, nodes: nextNodes };
      setNodes(nextNodes);
      scheduleSave();
      return newNode.id;
    },
    [episode, onCreateShot, scheduleSave]
  );

  const addImageNode = useCallback(
    (position: { x: number; y: number }) => {
      const newNode: StoryFlowNode = {
        id: makeNodeId("n_img"),
        type: "image",
        position,
        data: {},
      };
      const nextNodes = [...latestStateRef.current.nodes, newNode];
      latestStateRef.current = { ...latestStateRef.current, nodes: nextNodes };
      setNodes(nextNodes);
      scheduleSave();
      return newNode.id;
    },
    [scheduleSave]
  );

  const addVideoNode = useCallback(
    (position: { x: number; y: number }) => {
      const newNode: StoryFlowNode = {
        id: makeNodeId("n_vid"),
        type: "video",
        position,
        data: { label: "视频输出" },
      };
      const nextNodes = [...latestStateRef.current.nodes, newNode];
      latestStateRef.current = { ...latestStateRef.current, nodes: nextNodes };
      setNodes(nextNodes);
      scheduleSave();
      return newNode.id;
    },
    [scheduleSave]
  );

  const addCharacterNode = useCallback(
    (characterId: string, position: { x: number; y: number }) => {
      const newNode: StoryFlowNode = {
        id: makeNodeId("n_chr"),
        type: "character",
        position,
        data: { characterId },
      };
      const nextNodes = [...latestStateRef.current.nodes, newNode];
      latestStateRef.current = { ...latestStateRef.current, nodes: nextNodes };
      setNodes(nextNodes);
      scheduleSave();
      return newNode.id;
    },
    [scheduleSave]
  );

  const replaceCanvas = useCallback(
    async (nextNodes: StoryFlowNode[], nextEdges: Edge[]) => {
      const epId = hydratedIdRef.current ?? episode?.id;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const decoratedEdges = decorateEdges(nextEdges, nextNodes);
      latestStateRef.current = { nodes: nextNodes, edges: decoratedEdges };
      setNodes(nextNodes);
      setEdges(decoratedEdges);
      if (!epId) return;
      await persistCanvas(epId);
    },
    [episode?.id, persistCanvas]
  );

  /** Remove every node/edge; shot nodes also delete their shots (same as deleting the node). */
  const clearCanvas = useCallback(async () => {
    const shotIds = latestStateRef.current.nodes.flatMap((n) =>
      n.type === "shot" ? [n.data.shotId] : []
    );
    await replaceCanvas([], []);
    await Promise.all(shotIds.map((id) => onDeleteShot(id)));
  }, [replaceCanvas, onDeleteShot]);

  return {
    nodes,
    edges,
    saveStatus,
    saveError,
    retrySave,
    clearCanvas,
    initialViewport: episode?.canvas.viewport,
    onNodesChange,
    onEdgesChange,
    onConnect,
    onNodesDelete,
    onEdgesDelete,
    onViewportChange,
    updateNodeData,
    updateEdgeFrameAnchor,
    deleteNodeById,
    addShotNode,
    addImageNode,
    addVideoNode,
    addCharacterNode,
    replaceCanvas,
  };
}
