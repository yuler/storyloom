import { useCallback, useMemo } from "react";
import {
  normalizeShotKeyframePrompts,
  type FrameAnchorRole,
  type Scene,
  type Shot,
  type ShotKeyframePrompt,
} from "@storyloom/shared";
import type { QueryClient } from "@tanstack/react-query";
import type { Edge } from "@xyflow/react";
import { toast } from "@/components/ui/toast";
import { api, type EpisodeDetail } from "@/lib/api";
import {
  decorateEdges,
  hydrateEpisodeCanvas,
  toCanvasPayload,
} from "@/lib/canvasMerge";
import type { StoryFlowNode } from "@/types/canvas";

interface ActiveCanvasApi {
  nodes: StoryFlowNode[];
  edges: Edge[];
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  replaceCanvas: (
    nextNodes: StoryFlowNode[],
    nextEdges: Edge[]
  ) => Promise<void>;
}

interface UseReviewSceneCanvasesArgs {
  activeEpisode: EpisodeDetail | null;
  scenes: Scene[];
  activeSceneId: string | null;
  canvas: ActiveCanvasApi;
  shotsById: ReadonlyMap<string, Shot>;
  queryClient: QueryClient;
  onUpdateShot: (
    shotId: string,
    patch: { keyframePrompts?: ShotKeyframePrompt[] }
  ) => void;
}

export function useReviewSceneCanvases({
  activeEpisode,
  scenes,
  activeSceneId,
  canvas,
  shotsById,
  queryClient,
  onUpdateShot,
}: UseReviewSceneCanvasesArgs) {
  const reviewSceneCanvases = useMemo(() => {
    const map = new Map<string, { nodes: StoryFlowNode[]; edges: Edge[] }>();
    if (!activeEpisode) return map;
    if (scenes.length <= 1) {
      const onlySceneId = scenes[0]?.id;
      if (onlySceneId) {
        map.set(onlySceneId, { nodes: canvas.nodes, edges: canvas.edges });
      }
      return map;
    }
    for (const sc of scenes) {
      if (sc.id === activeSceneId) {
        map.set(sc.id, { nodes: canvas.nodes, edges: canvas.edges });
      } else {
        const hydrated = hydrateEpisodeCanvas({
          ...activeEpisode,
          canvas: sc.canvas,
          shots: activeEpisode.shots.filter((s) => s.sceneId === sc.id),
        });
        map.set(sc.id, {
          nodes: hydrated.nodes,
          edges: decorateEdges(hydrated.edges, hydrated.nodes),
        });
      }
    }
    return map;
  }, [activeEpisode, scenes, activeSceneId, canvas.nodes, canvas.edges]);

  const saveOtherSceneCanvas = useCallback(
    async (
      targetSceneId: string,
      nextNodes: StoryFlowNode[],
      nextEdges: Edge[]
    ) => {
      if (!activeEpisode) return;
      const targetScene = scenes.find((s) => s.id === targetSceneId);
      const payload = toCanvasPayload(
        nextNodes,
        nextEdges,
        targetScene?.canvas.viewport
      );
      try {
        const res = await api.scenes.saveCanvas(targetSceneId, payload);
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisode.id],
          (prev) => {
            if (!prev?.scenes) return prev;
            return {
              ...prev,
              scenes: prev.scenes.map((sc) =>
                sc.id === targetSceneId
                  ? { ...sc, canvas: payload, updatedAt: res.updatedAt }
                  : sc
              ),
            };
          }
        );
      } catch (err) {
        toast.add({
          type: "error",
          title: "保存场次画布失败",
          description: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [activeEpisode, scenes, queryClient]
  );

  const selectActiveVersion = useCallback(
    (shotId: string, generationId: string) => {
      const targetSceneId = shotsById.get(shotId)?.sceneId ?? null;
      const isCurrentCanvas =
        scenes.length <= 1 ||
        !targetSceneId ||
        targetSceneId === activeSceneId;
      const targetCanvas = isCurrentCanvas
        ? { nodes: canvas.nodes, edges: canvas.edges }
        : reviewSceneCanvases.get(targetSceneId);
      if (!targetCanvas) return;

      const shotNode = targetCanvas.nodes.find(
        (n) => n.type === "shot" && n.data.shotId === shotId
      );
      if (!shotNode) return;
      const outEdge = targetCanvas.edges.find((e) => e.source === shotNode.id);
      const vidNode = outEdge
        ? targetCanvas.nodes.find(
            (n) => n.id === outEdge.target && n.type === "video"
          )
        : undefined;
      if (!vidNode) return;

      if (isCurrentCanvas) {
        canvas.updateNodeData(vidNode.id, { activeVersionId: generationId });
      } else if (targetSceneId) {
        const nextNodes = targetCanvas.nodes.map((n) =>
          n.id === vidNode.id
            ? ({
                ...n,
                data: { ...n.data, activeVersionId: generationId },
              } as StoryFlowNode)
            : n
        );
        void saveOtherSceneCanvas(targetSceneId, nextNodes, targetCanvas.edges);
      }
    },
    [shotsById, scenes.length, activeSceneId, canvas, reviewSceneCanvases, saveOtherSceneCanvas]
  );

  const updateImageNodeData = useCallback(
    (
      nodeId: string,
      patch: Record<string, unknown>,
      targetSceneId?: string | null
    ) => {
      const isCurrentCanvas =
        scenes.length <= 1 ||
        !targetSceneId ||
        targetSceneId === activeSceneId;
      if (isCurrentCanvas) {
        canvas.updateNodeData(nodeId, patch);
        return;
      }
      const targetCanvas = reviewSceneCanvases.get(targetSceneId);
      if (!targetCanvas) return;

      const target = targetCanvas.nodes.find((n) => n.id === nodeId);
      const hasAssetSync =
        target?.type === "image" &&
        ("assetId" in patch || "assetUrl" in patch || "filename" in patch);
      const mirrorRootId =
        target?.type === "image"
          ? target.data.mirrorOfNodeId || target.id
          : null;
      const assetSyncPatch: Record<string, unknown> = {};
      if (hasAssetSync) {
        if ("assetId" in patch) assetSyncPatch.assetId = patch.assetId;
        if ("assetUrl" in patch) assetSyncPatch.assetUrl = patch.assetUrl;
        if ("filename" in patch) assetSyncPatch.filename = patch.filename;
      }

      const nextNodes = targetCanvas.nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: { ...node.data, ...patch },
          } as StoryFlowNode;
        }
        if (
          hasAssetSync &&
          mirrorRootId &&
          node.type === "image" &&
          (node.id === mirrorRootId ||
            node.data.mirrorOfNodeId === mirrorRootId)
        ) {
          return {
            ...node,
            data: { ...node.data, ...assetSyncPatch },
          } as StoryFlowNode;
        }
        return node;
      });
      void saveOtherSceneCanvas(targetSceneId, nextNodes, targetCanvas.edges);
    },
    [scenes.length, activeSceneId, canvas, reviewSceneCanvases, saveOtherSceneCanvas]
  );

  const removeKeyframeSlot = useCallback(
    async ({
      shotId,
      shotNodeId,
      nodeId,
      edgeId,
      frameRole,
    }: {
      shotId: string;
      shotNodeId: string;
      nodeId: string;
      edgeId?: string;
      frameRole: FrameAnchorRole;
    }) => {
      const targetShot = shotsById.get(shotId);
      if (targetShot && (frameRole === "middle" || frameRole === "last")) {
        const normalized = normalizeShotKeyframePrompts({
          imagePrompt: targetShot.imagePrompt,
          keyframePrompts: targetShot.keyframePrompts,
          mode: targetShot.mode,
        });
        const nextPrompts = normalized.filter((k) => k.role !== frameRole);
        onUpdateShot(targetShot.id, { keyframePrompts: nextPrompts });
      }
      const targetSceneId = targetShot?.sceneId ?? null;
      const isCurrentCanvas =
        scenes.length <= 1 ||
        !targetSceneId ||
        targetSceneId === activeSceneId;
      const targetCanvas = isCurrentCanvas
        ? { nodes: canvas.nodes, edges: canvas.edges }
        : reviewSceneCanvases.get(targetSceneId);
      if (!targetCanvas) return;

      const nextEdges = targetCanvas.edges.filter((e) =>
        edgeId
          ? e.id !== edgeId
          : !(e.source === nodeId && e.target === shotNodeId)
      );
      const stillReferenced = nextEdges.some(
        (e) => e.source === nodeId || e.target === nodeId
      );
      const stillMirrored = targetCanvas.nodes.some(
        (n) => n.type === "image" && n.data.mirrorOfNodeId === nodeId
      );
      const nextNodes =
        stillReferenced || stillMirrored
          ? targetCanvas.nodes
          : targetCanvas.nodes.filter((n) => n.id !== nodeId);
      if (isCurrentCanvas) {
        await canvas.replaceCanvas(nextNodes, nextEdges);
      } else if (targetSceneId) {
        await saveOtherSceneCanvas(targetSceneId, nextNodes, nextEdges);
      }
    },
    [
      shotsById,
      onUpdateShot,
      scenes.length,
      activeSceneId,
      canvas,
      reviewSceneCanvases,
      saveOtherSceneCanvas,
    ]
  );

  return {
    reviewSceneCanvases,
    selectActiveVersion,
    updateImageNodeData,
    removeKeyframeSlot,
  };
}
