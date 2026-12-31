import { useCallback, useMemo, useRef } from "react";
import { showPasteUndoToast } from "@/lib/pasteWithUndo";
import {
  addShotToCanvas,
  clampMiddleFramePosition,
  clearShotImageOnCanvas,
  deriveShotPlansFromEpisode,
  durationSecToFrames,
  ensureShotKeyframePlaceholders,
  flattenStoryboardKeyframeSlots,
  formatFrameAnchorLabel,
  getFirstKeyframePrompt,
  normalizeShotKeyframePrompts,
  readImageEdgeAnchor,
  removeShotImageFromCanvas,
  removeShotsFromCanvas,
  resolveCharacterStyling,
  resolveDefaults,
  resolveShotKeyframes,
  setShotCharactersOnCanvas,
  syncCharacterStylingOnCanvas,
  upsertShotImageOnCanvas,
  type CanvasEdge,
  type CanvasNode,
  type Character,
  type CharacterStyling,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type Project,
  type Shot,
  type ShotKeyframePrompt,
  type ShotMode,
  type StoryboardKeyframeStrategy,
  type StoryboardLongTakeStrategy,
  type StoryboardModeStrategy,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import type { QueryClient } from "@tanstack/react-query";
import type { Edge } from "@xyflow/react";
import { api, type EpisodeDetail } from "@/lib/api";
import type { StoryFlowNode } from "@/types/canvas";

interface UseEpisodeStoryboardArgs {
  project: Project | null;
  episode: EpisodeDetail | null;
  charactersById: ReadonlyMap<string, Character>;
  nodes: StoryFlowNode[];
  edges: Edge[];
  shotsById: ReadonlyMap<string, Shot>;
  queryClient: QueryClient;
  replaceCanvas: (nodes: StoryFlowNode[], edges: Edge[]) => Promise<void>;
  onUpdateShot: (
    shotId: string,
    patch: {
      sortOrder?: number;
      name?: string;
      imagePrompt?: string;
      keyframePrompts?: ShotKeyframePrompt[];
      projectAssetIds?: string[];
      prompt?: string;
      subtitle?: string;
      mode?: ShotMode;
      modeManual?: boolean;
      continueFromPrev?: boolean;
      length?: number | null;
    }
  ) => void;
}

export function useEpisodeStoryboard({
  project,
  episode,
  charactersById,
  nodes,
  edges,
  shotsById,
  queryClient,
  replaceCanvas,
  onUpdateShot,
}: UseEpisodeStoryboardArgs) {
  const fps = useMemo(
    () => (project && episode ? resolveDefaults(project, episode).fps : 24),
    [project, episode]
  );

  const shotPlans = useMemo<StoryboardShotPlan[]>(() => {
    if (!episode) return [];
    return deriveShotPlansFromEpisode({
      shots: episode.shots,
      nodes: nodes as unknown as CanvasNode[],
      edges: edges as unknown as CanvasEdge[],
      fps,
      charactersById,
      projectCast: project?.cast,
      characterStylingMap: episode.storyboard?.characterStylingMap,
      characterImageMap: episode.storyboard?.characterImageMap,
    });
  }, [episode, nodes, edges, fps, charactersById, project?.cast]);

  const updateCachedStoryboard = useCallback(
    (episodeId: string, storyboard: EpisodeStoryboard) => {
      queryClient.setQueryData<EpisodeDetail>(
        ["episode", episodeId],
        (prev) => (prev ? { ...prev, storyboard } : prev)
      );
    },
    [queryClient]
  );

  const generateStoryboard = useCallback(
    async (data: {
      story: string;
      durationSec?: number | null;
      shotCount?: number | null;
      modeStrategy: StoryboardModeStrategy;
      keyframeStrategy?: StoryboardKeyframeStrategy;
      longTakeStrategy?: StoryboardLongTakeStrategy;
      characterIds: string[];
      characterStylingMap?: Record<string, CharacterStyling>;
      projectAssetIds?: string[];
      styleHint: string;
    }) => {
      if (!episode) throw new Error("未选择分集");
      const res = await api.episodes.generateStoryboard(episode.id, data);
      queryClient.setQueryData<EpisodeDetail>(
        ["episode", episode.id],
        res.episode
      );
      await replaceCanvas(
        res.episode.canvas.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          position: n.position,
          data: n.data,
        })) as StoryFlowNode[],
        res.episode.canvas.edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle ?? undefined,
          targetHandle: e.targetHandle ?? undefined,
          data: e.data,
        }))
      );
      if (project?.id) {
        void queryClient.invalidateQueries({
          queryKey: ["projectAssets", project.id],
        });
      }
      return res;
    },
    [episode, project?.id, queryClient, replaceCanvas]
  );

  const saveStoryboard = useCallback(
    async (storyboard: EpisodeStoryboard) => {
      if (!episode) throw new Error("未选择分集");
      const saved = await api.episodes.saveStoryboard(episode.id, {
        ...storyboard,
        shots: [],
      });
      updateCachedStoryboard(episode.id, saved);

      // Keep canvas character nodes in sync with episode-level portrait selection
      const stylingMap = saved.characterStylingMap ?? {};
      const castByCharId = new Map(
        (project?.cast ?? []).map((m) => [m.characterId, m])
      );
      let curNodes = nodes as unknown as CanvasNode[];
      let curEdges = edges as unknown as CanvasEdge[];
      let canvasChanged = false;

      for (const charId of Object.keys(stylingMap)) {
        const ch = charactersById.get(charId);
        const portraitImageId = ch
          ? (resolveCharacterStyling(ch, {
              projectCast: castByCharId.get(charId),
              episodeStyling: stylingMap[charId],
              legacyImageId: saved.characterImageMap?.[charId],
            }).ref2vaImage?.id ?? null)
          : (stylingMap[charId]?.portraitImageId ?? null);
        const synced = syncCharacterStylingOnCanvas({
          characterId: charId,
          portraitImageId,
          nodes: curNodes,
          edges: curEdges,
        });
        if (synced.updated) {
          curNodes = synced.nodes;
          curEdges = synced.edges;
          canvasChanged = true;
        }
      }

      if (canvasChanged) {
        await replaceCanvas(
          curNodes as unknown as StoryFlowNode[],
          curEdges as unknown as Edge[]
        );
      }

      return saved;
    },
    [
      episode,
      project?.cast,
      charactersById,
      nodes,
      edges,
      updateCachedStoryboard,
      replaceCanvas,
    ]
  );

  const updateShotPlan = useCallback(
    async (shotId: string, patch: Partial<StoryboardShotPlan>) => {
      if (!episode) return;
      const currentPlan = shotPlans.find((s) => s.id === shotId);
      const shotPatch: {
        name?: string;
        imagePrompt?: string;
        keyframePrompts?: ShotKeyframePrompt[];
        projectAssetIds?: string[];
        prompt?: string;
        subtitle?: string;
        length?: number | null;
        mode?: ShotMode;
        modeManual?: boolean;
        continueFromPrev?: boolean;
      } = {};

      if (patch.title !== undefined) {
        const order = currentPlan?.order ?? 1;
        shotPatch.name = `镜 ${order}：${patch.title}`;
      }
      if (patch.keyframes !== undefined) {
        const nextMode = patch.mode ?? currentPlan?.mode ?? "i2v";
        const normalized = normalizeShotKeyframePrompts({
          imagePrompt: patch.imagePrompt ?? currentPlan?.imagePrompt ?? "",
          keyframePrompts: patch.keyframes.map((k) => ({
            role: k.role,
            ...(k.role === "middle" ? { position: k.position } : {}),
            prompt: k.prompt,
          })),
          mode: nextMode,
        });
        shotPatch.keyframePrompts = normalized;
        shotPatch.imagePrompt = getFirstKeyframePrompt(normalized, "");
      } else if (patch.imagePrompt !== undefined) {
        shotPatch.imagePrompt = patch.imagePrompt;
      }
      if (patch.videoPrompt !== undefined) {
        shotPatch.prompt = patch.videoPrompt;
      }
      if (patch.subtitle !== undefined) {
        shotPatch.subtitle = patch.subtitle;
      }
      if (patch.durationSec !== undefined) {
        shotPatch.length = durationSecToFrames(patch.durationSec, fps);
      }
      if (patch.mode !== undefined) {
        shotPatch.mode = patch.mode;
        shotPatch.modeManual = true;
      }
      if (patch.projectAssetIds !== undefined) {
        shotPatch.projectAssetIds = patch.projectAssetIds;
      }
      if (patch.continueFromPrev !== undefined) {
        shotPatch.continueFromPrev = patch.continueFromPrev;
      }

      if (Object.keys(shotPatch).length > 0) {
        onUpdateShot(shotId, shotPatch);
      }

      let curNodes = nodes as unknown as CanvasNode[];
      let curEdges = edges as unknown as CanvasEdge[];
      let canvasDirty = false;

      if (patch.keyframes !== undefined && currentPlan) {
        const prevRoles = new Set(
          resolveShotKeyframes(currentPlan).map((k) => k.role)
        );
        const nextRoles = new Set(patch.keyframes.map((k) => k.role));
        for (const role of prevRoles) {
          if (role !== "first" && !nextRoles.has(role)) {
            const cleared = removeShotImageFromCanvas({
              shotId,
              frameRole: role,
              nodes: curNodes,
              edges: curEdges,
            });
            if (cleared.updated) {
              curNodes = cleared.nodes;
              curEdges = cleared.edges;
              canvasDirty = true;
            }
          }
        }

        const nextMiddle = patch.keyframes.find((k) => k.role === "middle");
        if (nextMiddle) {
          const nextPos = clampMiddleFramePosition(nextMiddle.position, 50);
          const shotNode = curNodes.find(
            (n) => n.type === "shot" && n.data.shotId === shotId
          );
          if (shotNode) {
            let posUpdated = false;
            const updatedEdges = curEdges.map((e) => {
              if (e.target !== shotNode.id) return e;
              const anchor = readImageEdgeAnchor(e.data);
              if (anchor.role !== "middle" || anchor.position === nextPos) {
                return e;
              }
              posUpdated = true;
              return {
                ...e,
                data: { ...(e.data ?? {}), frameRole: "middle", framePosition: nextPos },
              };
            });
            if (posUpdated) {
              curEdges = updatedEdges;
              canvasDirty = true;
            }
          }
        }
      }

      if (patch.mode === "ref2va") {
        const cleared = removeShotImageFromCanvas({
          shotId,
          nodes: curNodes,
          edges: curEdges,
        });
        if (cleared.updated) {
          curNodes = cleared.nodes;
          curEdges = cleared.edges;
          canvasDirty = true;
        }
      } else if (patch.keyframes !== undefined || patch.mode !== undefined) {
        const nextShots = episode.shots.map((s) =>
          s.id === shotId
            ? {
                ...s,
                ...(shotPatch.name !== undefined ? { name: shotPatch.name } : {}),
                ...(shotPatch.mode !== undefined ? { mode: shotPatch.mode } : {}),
                ...(shotPatch.imagePrompt !== undefined
                  ? { imagePrompt: shotPatch.imagePrompt }
                  : {}),
                ...(shotPatch.keyframePrompts !== undefined
                  ? { keyframePrompts: shotPatch.keyframePrompts }
                  : {}),
              }
            : s
        );
        const ensured = ensureShotKeyframePlaceholders({
          shots: nextShots,
          nodes: curNodes,
          edges: curEdges,
        });
        if (ensured.updated) {
          curNodes = ensured.nodes;
          curEdges = ensured.edges;
          canvasDirty = true;
        }
      }

      if (patch.imageAssetId === null) {
        const cleared = clearShotImageOnCanvas({
          shotId,
          frameRole: "first",
          nodes: curNodes,
          edges: curEdges,
        });
        if (cleared.updated) {
          curNodes = cleared.nodes;
          curEdges = cleared.edges;
          canvasDirty = true;
        }
      }

      if (
        patch.characterIds !== undefined ||
        patch.characterPortraitOverrides !== undefined
      ) {
        const nextCharIds =
          patch.characterIds ?? currentPlan?.characterIds ?? [];
        const nextOverrides =
          patch.characterPortraitOverrides ??
          currentPlan?.characterPortraitOverrides ??
          {};
        const rewired = setShotCharactersOnCanvas({
          shotId,
          characterIds: nextCharIds,
          portraitOverrides: nextOverrides,
          nodes: curNodes,
          edges: curEdges,
          charactersById,
          projectCast: project?.cast,
          characterStylingMap: episode.storyboard?.characterStylingMap,
          characterImageMap: episode.storyboard?.characterImageMap,
        });
        if (rewired.updated) {
          curNodes = rewired.nodes;
          curEdges = rewired.edges;
          canvasDirty = true;
        }
      }

      if (canvasDirty) {
        await replaceCanvas(
          curNodes as unknown as StoryFlowNode[],
          curEdges as unknown as Edge[]
        );
      }
    },
    [
      episode,
      shotPlans,
      fps,
      nodes,
      edges,
      charactersById,
      project?.cast,
      onUpdateShot,
      replaceCanvas,
    ]
  );

  const addShot = useCallback(async () => {
    if (!episode) return;
    const nextOrder = shotPlans.length + 1;
    const name = `镜 ${nextOrder}：新镜头`;
    const created = await api.shots.create({
      episodeId: episode.id,
      name,
      mode: "i2v",
      length: durationSecToFrames(4, fps),
    });
    const addedCanvas = addShotToCanvas({
      shotId: created.id,
      label: name,
      nodes: nodes as unknown as CanvasNode[],
      edges: edges as unknown as CanvasEdge[],
    });
    const nextShots = [...episode.shots, created];
    const nextCanvas = ensureShotKeyframePlaceholders({
      shots: nextShots,
      nodes: addedCanvas.nodes,
      edges: addedCanvas.edges,
    });
    queryClient.setQueryData<EpisodeDetail>(["episode", episode.id], (prev) =>
      prev ? { ...prev, shots: [...prev.shots, created] } : prev
    );
    await replaceCanvas(
      nextCanvas.nodes as unknown as StoryFlowNode[],
      nextCanvas.edges as unknown as Edge[]
    );
  }, [episode, shotPlans.length, fps, nodes, edges, queryClient, replaceCanvas]);

  const deleteShot = useCallback(
    async (shotId: string) => {
      if (!episode) return;
      await api.shots.delete(shotId);
      const nextCanvas = removeShotsFromCanvas({
        nodes: nodes as unknown as CanvasNode[],
        edges: edges as unknown as CanvasEdge[],
        shotIds: new Set([shotId]),
      });
      queryClient.setQueryData<EpisodeDetail>(["episode", episode.id], (prev) =>
        prev
          ? { ...prev, shots: prev.shots.filter((s) => s.id !== shotId) }
          : prev
      );
      await replaceCanvas(
        nextCanvas.nodes as unknown as StoryFlowNode[],
        nextCanvas.edges as unknown as Edge[]
      );
    },
    [episode, nodes, edges, queryClient, replaceCanvas]
  );

  const moveShot = useCallback(
    async (shotId: string, direction: "up" | "down") => {
      if (!episode) return;
      const orderedIds = shotPlans.map((s) => s.id);
      const idx = orderedIds.indexOf(shotId);
      if (idx === -1) return;
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= orderedIds.length) return;

      const nextIds = [...orderedIds];
      const [moved] = nextIds.splice(idx, 1);
      nextIds.splice(targetIdx, 0, moved);

      const updatedShots = await api.shots.reorder(episode.id, nextIds);
      queryClient.setQueryData<EpisodeDetail>(["episode", episode.id], (prev) =>
        prev ? { ...prev, shots: updatedShots } : prev
      );
    },
    [episode, shotPlans, queryClient]
  );

  const canvasRef = useRef({ nodes, edges });
  canvasRef.current = { nodes, edges };

  const uploadShotImage = useCallback(
    async (
      shotId: string,
      file: File,
      frameRole: FrameAnchorRole = "first",
      framePosition?: number,
      options?: { isPaste?: boolean }
    ) => {
      if (!episode) return;
      const targetPlan = shotPlans.find((s) => s.id === shotId);
      const prevKf = targetPlan?.keyframes?.find((k) => k.role === frameRole);
      const prevAssetId = prevKf?.assetId;
      const prevAssetUrl = prevKf?.assetUrl;
      const asset = await api.assets.upload(file);
      const roleLabel = formatFrameAnchorLabel(frameRole, framePosition);
      const label = targetPlan
        ? `镜 ${targetPlan.order} ${roleLabel}：${targetPlan.title}`
        : asset.filename;

      const res = upsertShotImageOnCanvas({
        shotId,
        label,
        assetId: asset.id,
        assetUrl: asset.url,
        frameRole,
        framePosition,
        nodes: canvasRef.current.nodes as unknown as CanvasNode[],
        edges: canvasRef.current.edges as unknown as CanvasEdge[],
      });
      if (res.updated) {
        await replaceCanvas(
          res.nodes as unknown as StoryFlowNode[],
          res.edges as unknown as Edge[]
        );
        const shot = shotsById.get(shotId);
        if (shot && !shot.modeManual && shot.mode !== "i2v") {
          onUpdateShot(shot.id, { mode: "i2v" });
        }
        if (options?.isPaste) {
          showPasteUndoToast({
            key: `keyframe:${shotId}:${frameRole}`,
            kind: "image",
            undo: async () => {
              if (prevAssetId && prevAssetUrl) {
                const restored = upsertShotImageOnCanvas({
                  shotId,
                  label,
                  assetId: prevAssetId,
                  assetUrl: prevAssetUrl,
                  frameRole,
                  framePosition,
                  nodes: canvasRef.current.nodes as unknown as CanvasNode[],
                  edges: canvasRef.current.edges as unknown as CanvasEdge[],
                });
                if (restored.updated) {
                  await replaceCanvas(
                    restored.nodes as unknown as StoryFlowNode[],
                    restored.edges as unknown as Edge[]
                  );
                }
              } else {
                const cleared = clearShotImageOnCanvas({
                  shotId,
                  frameRole,
                  nodes: canvasRef.current.nodes as unknown as CanvasNode[],
                  edges: canvasRef.current.edges as unknown as CanvasEdge[],
                });
                if (cleared.updated) {
                  await replaceCanvas(
                    cleared.nodes as unknown as StoryFlowNode[],
                    cleared.edges as unknown as Edge[]
                  );
                }
              }
            },
          });
        }
      }
    },
    [episode, shotPlans, shotsById, replaceCanvas, onUpdateShot]
  );

  const clearShotImage = useCallback(
    async (shotId: string, frameRole?: FrameAnchorRole) => {
      if (!episode) return;
      const cleared = clearShotImageOnCanvas({
        shotId,
        frameRole,
        nodes: nodes as unknown as CanvasNode[],
        edges: edges as unknown as CanvasEdge[],
      });
      if (cleared.updated) {
        await replaceCanvas(
          cleared.nodes as unknown as StoryFlowNode[],
          cleared.edges as unknown as Edge[]
        );
      }
    },
    [episode, nodes, edges, replaceCanvas]
  );

  const batchUploadImages = useCallback(
    async (files: File[]) => {
      if (!episode || files.length === 0) return;
      const slots = flattenStoryboardKeyframeSlots(shotPlans);
      const count = Math.min(files.length, slots.length);

      let curNodes = nodes as unknown as CanvasNode[];
      let curEdges = edges as unknown as CanvasEdge[];
      let canvasChanged = false;
      const shotsToSwitchI2v = new Set<string>();

      for (let i = 0; i < count; i++) {
        const slot = slots[i];
        const asset = await api.assets.upload(files[i]);
        const res = upsertShotImageOnCanvas({
          shotId: slot.shot.id,
          label: slot.label,
          assetId: asset.id,
          assetUrl: asset.url,
          frameRole: slot.keyframe.role,
          framePosition: slot.keyframe.position,
          nodes: curNodes,
          edges: curEdges,
        });
        if (res.updated) {
          curNodes = res.nodes;
          curEdges = res.edges;
          canvasChanged = true;
          const shot = shotsById.get(slot.shot.id);
          if (shot && !shot.modeManual && shot.mode !== "i2v") {
            shotsToSwitchI2v.add(shot.id);
          }
        }
      }

      if (canvasChanged) {
        await replaceCanvas(
          curNodes as unknown as StoryFlowNode[],
          curEdges as unknown as Edge[]
        );
        for (const shotId of shotsToSwitchI2v) {
          onUpdateShot(shotId, { mode: "i2v" });
        }
      }
    },
    [episode, shotPlans, nodes, edges, shotsById, replaceCanvas, onUpdateShot]
  );

  return {
    shotPlans,
    generateStoryboard,
    saveStoryboard,
    updateShotPlan,
    addShot,
    deleteShot,
    moveShot,
    uploadShotImage,
    clearShotImage,
    batchUploadImages,
  };
}
