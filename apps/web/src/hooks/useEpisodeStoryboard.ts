import { useCallback, useMemo } from "react";
import {
  addShotToCanvas,
  deriveShotPlansFromEpisode,
  durationSecToFrames,
  removeShotImageFromCanvas,
  removeShotsFromCanvas,
  resolveCharacterStyling,
  resolveDefaults,
  setShotCharactersOnCanvas,
  syncCharacterStylingOnCanvas,
  upsertShotImageOnCanvas,
  type CanvasEdge,
  type CanvasNode,
  type Character,
  type CharacterStyling,
  type EpisodeStoryboard,
  type Project,
  type Shot,
  type ShotMode,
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
      prompt?: string;
      subtitle?: string;
      mode?: ShotMode;
      modeManual?: boolean;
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
      characterIds: string[];
      characterStylingMap?: Record<string, CharacterStyling>;
      styleHint: string;
    }) => {
      if (!episode) throw new Error("未选择分集");
      const res = await api.episodes.generateStoryboard(episode.id, data);
      queryClient.setQueryData<EpisodeDetail>(
        ["episode", episode.id],
        res.episode
      );
      return res;
    },
    [episode, queryClient]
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
        prompt?: string;
        subtitle?: string;
        length?: number | null;
        mode?: ShotMode;
        modeManual?: boolean;
      } = {};

      if (patch.title !== undefined) {
        const order = currentPlan?.order ?? 1;
        shotPatch.name = `镜 ${order}：${patch.title}`;
      }
      if (patch.imagePrompt !== undefined) {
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

      if (Object.keys(shotPatch).length > 0) {
        onUpdateShot(shotId, shotPatch);
      }

      if (patch.imageAssetId === null) {
        const cleared = removeShotImageFromCanvas({
          shotId,
          nodes: nodes as unknown as CanvasNode[],
          edges: edges as unknown as CanvasEdge[],
        });
        if (cleared.updated) {
          await replaceCanvas(
            cleared.nodes as unknown as StoryFlowNode[],
            cleared.edges as unknown as Edge[]
          );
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
          nodes: nodes as unknown as CanvasNode[],
          edges: edges as unknown as CanvasEdge[],
          charactersById,
          projectCast: project?.cast,
          characterStylingMap: episode.storyboard?.characterStylingMap,
          characterImageMap: episode.storyboard?.characterImageMap,
        });
        if (rewired.updated) {
          await replaceCanvas(
            rewired.nodes as unknown as StoryFlowNode[],
            rewired.edges as unknown as Edge[]
          );
        }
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
    const nextCanvas = addShotToCanvas({
      shotId: created.id,
      label: name,
      nodes: nodes as unknown as CanvasNode[],
      edges: edges as unknown as CanvasEdge[],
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

  const uploadShotImage = useCallback(
    async (shotId: string, file: File) => {
      if (!episode) return;
      const targetPlan = shotPlans.find((s) => s.id === shotId);
      const asset = await api.assets.upload(file);
      const label = targetPlan
        ? `镜 ${targetPlan.order} 首帧：${targetPlan.title}`
        : asset.filename;

      const res = upsertShotImageOnCanvas({
        shotId,
        label,
        assetId: asset.id,
        assetUrl: asset.url,
        nodes: nodes as unknown as CanvasNode[],
        edges: edges as unknown as CanvasEdge[],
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
      }
    },
    [episode, shotPlans, nodes, edges, shotsById, replaceCanvas, onUpdateShot]
  );

  const batchUploadImages = useCallback(
    async (files: File[]) => {
      if (!episode || files.length === 0) return;
      const i2vPlans = shotPlans.filter((s) => (s.mode ?? "i2v") !== "ref2va");
      const count = Math.min(files.length, i2vPlans.length);

      let curNodes = nodes as unknown as CanvasNode[];
      let curEdges = edges as unknown as CanvasEdge[];
      let canvasChanged = false;
      const shotsToSwitchI2v: string[] = [];

      for (let i = 0; i < count; i++) {
        const plan = i2vPlans[i];
        const asset = await api.assets.upload(files[i]);
        const res = upsertShotImageOnCanvas({
          shotId: plan.id,
          label: `镜 ${plan.order} 首帧：${plan.title}`,
          assetId: asset.id,
          assetUrl: asset.url,
          nodes: curNodes,
          edges: curEdges,
        });
        if (res.updated) {
          curNodes = res.nodes;
          curEdges = res.edges;
          canvasChanged = true;
          const shot = shotsById.get(plan.id);
          if (shot && !shot.modeManual && shot.mode !== "i2v") {
            shotsToSwitchI2v.push(shot.id);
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
    batchUploadImages,
  };
}
