import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  type FrameAnchorRole,
  type Shot,
  type ShotMode,
} from "@storyloom/shared";
import {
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
import {
  canRedoCanvas,
  canUndoCanvas,
  canvasSnapshotsEqual,
  cloneCanvasSnapshot,
  createCanvasHistory,
  pruneStaleShotNodes,
  pushCanvasSnapshot,
  redoCanvasSnapshot,
  undoCanvasSnapshot,
  type CanvasHistoryState,
  type CanvasSnapshot,
} from "@/lib/canvasHistory";
import {
  applyEdgeFrameAnchorUpdate,
  buildConnectedEdges,
  decorateEdges,
  hydrateEpisodeCanvas,
  mergeRemoteCanvasUpdate,
  toCanvasPayload,
} from "@/lib/canvasMerge";
import type { StoryFlowNode } from "@/types/canvas";

export type CanvasSaveStatus = "saved" | "saving" | "dirty" | "error";

interface UseEpisodeCanvasArgs {
  episode: EpisodeDetail | null;
  activeSceneId?: string | null;
  shotsById: Map<string, Shot>;
  onCreateShot: (episodeId: string) => Promise<Shot>;
  onUpdateShot: (shotId: string, patch: { mode?: ShotMode }) => void;
  onDeleteShot: (shotId: string) => Promise<void>;
}

function makeNodeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function useEpisodeCanvas({
  episode,
  activeSceneId = null,
  shotsById,
  onCreateShot,
  onUpdateShot,
  onDeleteShot,
}: UseEpisodeCanvasArgs) {
  const [nodes, setNodes] = useState<StoryFlowNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [saveStatus, setSaveStatus] = useState<CanvasSaveStatus>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [history, setHistory] = useState<CanvasHistoryState>(() =>
    createCanvasHistory()
  );

  const queryClient = useQueryClient();
  const hydratedIdRef = useRef<string | null>(null);
  const activeSceneIdRef = useRef<string | null>(activeSceneId);
  activeSceneIdRef.current = activeSceneId;
  const lastLocalSaveAtRef = useRef<string | null>(null);
  const lastSyncedRef = useRef<CanvasSnapshot | null>(null);
  const saveStatusRef = useRef(saveStatus);
  saveStatusRef.current = saveStatus;
  const viewportRef = useRef<Viewport | undefined>(undefined);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestStateRef = useRef({ nodes, edges });
  latestStateRef.current = { nodes, edges };
  const historyRef = useRef(history);
  historyRef.current = history;
  const dragSnapshotRef = useRef<CanvasSnapshot | null>(null);

  const flushPendingSaveForCurrent = useCallback(() => {
    if (!saveTimerRef.current) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const prevKey = hydratedIdRef.current;
    if (!prevKey) return;
    const snapshot = cloneCanvasSnapshot(
      latestStateRef.current.nodes,
      latestStateRef.current.edges
    );
    const payload = toCanvasPayload(
      snapshot.nodes,
      snapshot.edges,
      viewportRef.current
    );
    const [realEpisodeId, targetSceneId] = prevKey.includes(":")
      ? prevKey.split(":", 2)
      : [prevKey, null];
    const req = targetSceneId
      ? api.scenes.saveCanvas(targetSceneId, payload)
      : api.episodes.saveCanvas(realEpisodeId, payload);
    void req
      .then((res) => {
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", realEpisodeId],
          (prev) => {
            if (!prev) return prev;
            if (targetSceneId && prev.scenes) {
              return {
                ...prev,
                updatedAt: res.updatedAt,
                scenes: prev.scenes.map((sc) =>
                  sc.id === targetSceneId
                    ? { ...sc, canvas: payload, updatedAt: res.updatedAt }
                    : sc
                ),
              };
            }
            return { ...prev, canvas: payload, updatedAt: res.updatedAt };
          }
        );
      })
      .catch((err) => {
        console.error("Failed to flush pending canvas save:", err);
      });
  }, [queryClient]);

  const recordHistory = useCallback((snapshot?: CanvasSnapshot) => {
    const target = snapshot ?? latestStateRef.current;
    const next = pushCanvasSnapshot(historyRef.current, target);
    if (next !== historyRef.current) {
      historyRef.current = next;
      setHistory(next);
    }
  }, []);

  const resetHistory = useCallback(() => {
    dragSnapshotRef.current = null;
    if (
      historyRef.current.past.length > 0 ||
      historyRef.current.future.length > 0
    ) {
      const empty = createCanvasHistory();
      historyRef.current = empty;
      setHistory(empty);
    }
  }, []);

  useEffect(() => {
    if (!episode) {
      // Flush any pending save for the previous episode before clearing local state.
      flushPendingSaveForCurrent();
      hydratedIdRef.current = null;
      lastLocalSaveAtRef.current = null;
      lastSyncedRef.current = null;
      resetHistory();
      setNodes([]);
      setEdges([]);
      setSaveStatus("saved");
      setSaveError(null);
      return;
    }

    const { nodes: hydratedNodes, edges: hydratedEdges } =
      hydrateEpisodeCanvas(episode);

    const liveShotIds = new Set(episode.shots.map((shot) => shot.id));
    const localHasStaleShotIds = latestStateRef.current.nodes.some(
      (node) =>
        node.type === "shot" &&
        typeof node.data.shotId === "string" &&
        node.data.shotId.length > 0 &&
        !liveShotIds.has(node.data.shotId)
    );

    const hydrateKey = activeSceneId
      ? `${episode.id}:${activeSceneId}`
      : episode.id;
    const isSameEpisode = hydratedIdRef.current === hydrateKey;
    if (isSameEpisode && !localHasStaleShotIds) {
      // Skip echo of our own save.
      if (
        lastLocalSaveAtRef.current &&
        episode.updatedAt === lastLocalSaveAtRef.current
      ) {
        return;
      }
      // When local edits are pending, merge non-conflicting remote changes instead of dropping them.
      if (saveStatusRef.current !== "saved") {
        const merged = mergeRemoteCanvasUpdate({
          localNodes: latestStateRef.current.nodes,
          localEdges: latestStateRef.current.edges,
          remoteNodes: hydratedNodes,
          remoteEdges: hydratedEdges,
          baseNodes: lastSyncedRef.current?.nodes,
          baseEdges: lastSyncedRef.current?.edges,
        });
        // Rebase undo/redo snapshots onto the same remote update so that undoing
        // a local edit does not drop remote changes (e.g. generated assets or
        // nodes added on the server) that were merged while editing.
        const rebaseSnapshot = (snapshot: CanvasSnapshot): CanvasSnapshot => {
          const rebased = mergeRemoteCanvasUpdate({
            localNodes: snapshot.nodes,
            localEdges: snapshot.edges,
            remoteNodes: hydratedNodes,
            remoteEdges: hydratedEdges,
            baseNodes: lastSyncedRef.current?.nodes,
            baseEdges: lastSyncedRef.current?.edges,
          });
          return rebased.changed
            ? { nodes: rebased.nodes, edges: rebased.edges }
            : snapshot;
        };
        const currentHistory = historyRef.current;
        if (currentHistory.past.length > 0 || currentHistory.future.length > 0) {
          const nextHistory: CanvasHistoryState = {
            past: currentHistory.past.map(rebaseSnapshot),
            future: currentHistory.future.map(rebaseSnapshot),
          };
          historyRef.current = nextHistory;
          setHistory(nextHistory);
        }
        if (dragSnapshotRef.current) {
          dragSnapshotRef.current = rebaseSnapshot(dragSnapshotRef.current);
        }
        lastSyncedRef.current = cloneCanvasSnapshot(hydratedNodes, hydratedEdges);
        if (merged.changed) {
          latestStateRef.current = { nodes: merged.nodes, edges: merged.edges };
          setNodes(merged.nodes);
          setEdges(merged.edges);
        }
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
      if (incomingSig === currentSig) {
        lastSyncedRef.current = cloneCanvasSnapshot(hydratedNodes, hydratedEdges);
        return;
      }
    }

    if (localHasStaleShotIds && saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (!isSameEpisode) {
      // Flush pending edits on the previous episode/scene before switching state.
      flushPendingSaveForCurrent();
      resetHistory();
    }
    hydratedIdRef.current = hydrateKey;
    viewportRef.current = episode.canvas.viewport;
    lastSyncedRef.current = cloneCanvasSnapshot(hydratedNodes, hydratedEdges);
    const decorated = decorateEdges(hydratedEdges, hydratedNodes);
    latestStateRef.current = { nodes: hydratedNodes, edges: decorated };
    setNodes(hydratedNodes);
    setEdges(decorated);
    setSaveStatus("saved");
    setSaveError(null);
  }, [episode, activeSceneId, resetHistory, flushPendingSaveForCurrent]);

  const persistCanvasRef = useRef<((epId: string) => Promise<boolean>) | null>(
    null
  );

  const persistCanvas = useCallback(
    async (epId: string) => {
      if (hydratedIdRef.current && hydratedIdRef.current !== epId) {
        return false;
      }
      const snapshotBeforeSave = cloneCanvasSnapshot(
        latestStateRef.current.nodes,
        latestStateRef.current.edges
      );
      const payload = toCanvasPayload(
        snapshotBeforeSave.nodes,
        snapshotBeforeSave.edges,
        viewportRef.current
      );
      setSaveStatus("saving");
      setSaveError(null);
      try {
        const [realEpisodeId, sceneId] = epId.includes(":")
          ? epId.split(":", 2)
          : [epId, null];
        const res = sceneId
          ? await api.scenes.saveCanvas(sceneId, payload)
          : await api.episodes.saveCanvas(realEpisodeId, payload);

        // Keep TanStack Query cache synchronized so scene/episode switches never roll back saved edits.
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", realEpisodeId],
          (prev) => {
            if (!prev) return prev;
            if (sceneId && prev.scenes) {
              return {
                ...prev,
                updatedAt: res.updatedAt,
                scenes: prev.scenes.map((sc) =>
                  sc.id === sceneId
                    ? { ...sc, canvas: payload, updatedAt: res.updatedAt }
                    : sc
                ),
              };
            }
            return { ...prev, canvas: payload, updatedAt: res.updatedAt };
          }
        );

        if (hydratedIdRef.current !== epId) {
          return true;
        }
        lastLocalSaveAtRef.current = res.updatedAt;
        lastSyncedRef.current = snapshotBeforeSave;
        const current = cloneCanvasSnapshot(
          latestStateRef.current.nodes,
          latestStateRef.current.edges
        );
        if (!canvasSnapshotsEqual(current, snapshotBeforeSave)) {
          // Local edits or a merged remote update landed while this save was in
          // flight. Keep the canvas dirty and save again so they are persisted.
          setSaveStatus("dirty");
          setSaveError(null);
          if (!saveTimerRef.current && hydratedIdRef.current === epId) {
            saveTimerRef.current = setTimeout(() => {
              saveTimerRef.current = null;
              void persistCanvasRef.current?.(epId);
            }, 450);
          }
          return true;
        }
        setSaveStatus("saved");
        setSaveError(null);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("Failed to save canvas:", err);
        if (hydratedIdRef.current === epId) {
          setSaveStatus("error");
          setSaveError(message);
        }
        toast.add({
          type: "error",
          title: "画布保存失败",
          description: message,
        });
        return false;
      }
    },
    [queryClient]
  );
  persistCanvasRef.current = persistCanvas;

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
      flushPendingSaveForCurrent();
    };
  }, [flushPendingSaveForCurrent]);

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
      const hasDragStart = changes.some(
        (c) => c.type === "position" && c.dragging === true
      );
      const hasDragEnd = changes.some(
        (c) => c.type === "position" && c.dragging === false
      );
      if (hasDragStart && dragSnapshotRef.current === null) {
        dragSnapshotRef.current = cloneCanvasSnapshot(
          latestStateRef.current.nodes,
          latestStateRef.current.edges
        );
      }

      const nextNodes = applyNodeChanges(changes, latestStateRef.current.nodes);
      latestStateRef.current = { ...latestStateRef.current, nodes: nextNodes };
      setNodes(nextNodes);

      if (hasDragEnd && dragSnapshotRef.current !== null) {
        const afterDrag = cloneCanvasSnapshot(
          nextNodes,
          latestStateRef.current.edges
        );
        if (!canvasSnapshotsEqual(dragSnapshotRef.current, afterDrag)) {
          recordHistory(dragSnapshotRef.current);
        }
        dragSnapshotRef.current = null;
      }

      const shouldPersist = changes.some((c) => {
        if (c.type === "select" || c.type === "dimensions") return false;
        if (c.type === "position" && c.dragging === true) return false;
        return true;
      });
      if (shouldPersist) {
        scheduleSave();
      }
    },
    [recordHistory, scheduleSave]
  );

  const onEdgesChange: OnEdgesChange = useCallback(
    (changes) => {
      // Edge removals are recorded by onEdgesDelete, which runs first and still
      // sees the pre-delete edges. Recording here as well would push the
      // post-delete state and make the first undo a no-op.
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
      recordHistory({ nodes: curNodes, edges: curEdges });
      const nextEdges = buildConnectedEdges(connection, curNodes, curEdges);
      latestStateRef.current = { nodes: curNodes, edges: nextEdges };
      setEdges(nextEdges);
      scheduleSave();
      syncInferredModes(curNodes, nextEdges);
    },
    [recordHistory, scheduleSave, syncInferredModes]
  );

  const updateEdgeFrameAnchor = useCallback(
    (edgeId: string, role: FrameAnchorRole, position?: number) => {
      const { nodes: curNodes, edges: curEdges } = latestStateRef.current;
      const nextEdges = applyEdgeFrameAnchorUpdate(
        curNodes,
        curEdges,
        edgeId,
        role,
        position
      );
      if (!nextEdges) return;
      recordHistory({ nodes: curNodes, edges: curEdges });
      latestStateRef.current = { nodes: curNodes, edges: nextEdges };
      setEdges(nextEdges);
      scheduleSave();
    },
    [recordHistory, scheduleSave]
  );

  const onNodesDelete = useCallback(
    (deleted: StoryFlowNode[]) => {
      // Node deletion is guarded by a confirmation dialog and is not undoable.
      // Drop history so a later undo cannot jump back to a snapshot from before
      // the deletion (which could resurrect deleted nodes or their edges).
      if (deleted.length > 0) {
        resetHistory();
      }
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
    [onDeleteShot, resetHistory, scheduleSave, syncInferredModes]
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const deletedIds = new Set(deleted.map((e) => e.id));
      const curEdges = latestStateRef.current.edges;
      if (curEdges.some((e) => deletedIds.has(e.id))) {
        recordHistory();
      }
      const nextEdges = curEdges.filter((e) => !deletedIds.has(e.id));
      latestStateRef.current = { ...latestStateRef.current, edges: nextEdges };
      syncInferredModes(latestStateRef.current.nodes, nextEdges);
      scheduleSave();
    },
    [recordHistory, scheduleSave, syncInferredModes]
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
      // Same as keyboard deletion: node removal is not undoable, so clear history.
      resetHistory();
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
    [onDeleteShot, resetHistory, scheduleSave, syncInferredModes]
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
      recordHistory();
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
    [recordHistory, scheduleSave]
  );

  const addVideoNode = useCallback(
    (position: { x: number; y: number }) => {
      recordHistory();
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
    [recordHistory, scheduleSave]
  );

  const addCharacterNode = useCallback(
    (characterId: string, position: { x: number; y: number }) => {
      recordHistory();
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
    [recordHistory, scheduleSave]
  );

  const replaceCanvas = useCallback(
    async (
      nextNodes: StoryFlowNode[],
      nextEdges: Edge[],
      options?: { recordHistory?: boolean }
    ) => {
      if (options?.recordHistory !== false) {
        recordHistory();
      }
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
    [episode?.id, persistCanvas, recordHistory]
  );

  const applyHistorySnapshot = useCallback(
    (nextHistory: CanvasHistoryState, snapshot: CanvasSnapshot) => {
      const pruned = pruneStaleShotNodes(snapshot, new Set(shotsById.keys()));
      const decorated = decorateEdges(pruned.edges, pruned.nodes);
      dragSnapshotRef.current = null;
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      latestStateRef.current = { nodes: pruned.nodes, edges: decorated };
      setNodes(pruned.nodes);
      setEdges(decorated);
      syncInferredModes(pruned.nodes, decorated);
      scheduleSave();
    },
    [scheduleSave, shotsById, syncInferredModes]
  );

  const undo = useCallback(() => {
    const res = undoCanvasSnapshot(historyRef.current, latestStateRef.current);
    if (!res.snapshot) return;
    applyHistorySnapshot(res.history, res.snapshot);
  }, [applyHistorySnapshot]);

  const redo = useCallback(() => {
    const res = redoCanvasSnapshot(historyRef.current, latestStateRef.current);
    if (!res.snapshot) return;
    applyHistorySnapshot(res.history, res.snapshot);
  }, [applyHistorySnapshot]);

  /** Remove every node/edge; shot nodes also delete their shots (same as deleting the node). */
  const clearCanvas = useCallback(async () => {
    const shotIds = latestStateRef.current.nodes.flatMap((n) =>
      n.type === "shot" ? [n.data.shotId] : []
    );
    resetHistory();
    await replaceCanvas([], [], { recordHistory: false });
    await Promise.all(shotIds.map((id) => onDeleteShot(id)));
  }, [replaceCanvas, onDeleteShot, resetHistory]);

  return {
    nodes,
    edges,
    saveStatus,
    saveError,
    retrySave,
    clearCanvas,
    undo,
    redo,
    canUndo: canUndoCanvas(history),
    canRedo: canRedoCanvas(history),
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
