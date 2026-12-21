import { useCallback } from "react";
import {
  durationSecToFrames,
  resolveDefaults,
  type EpisodeStoryboard,
  type Project,
  type Shot,
  type ShotMode,
  type StoryboardModeStrategy,
} from "@storyloom/shared";
import type { QueryClient } from "@tanstack/react-query";
import type { Edge } from "@xyflow/react";
import { api, type EpisodeDetail } from "@/lib/api";
import {
  buildStoryboardCanvasSync,
  upsertShotImageOnCanvas,
  type SyncedShotPair,
} from "@/lib/storyboardCanvas";
import type { StoryFlowNode } from "@/types/canvas";

interface UseEpisodeStoryboardArgs {
  project: Project | null;
  episode: EpisodeDetail | null;
  nodes: StoryFlowNode[];
  edges: Edge[];
  shotsById: ReadonlyMap<string, Shot>;
  queryClient: QueryClient;
  replaceCanvas: (nodes: StoryFlowNode[], edges: Edge[]) => Promise<void>;
  onUpdateShot: (shotId: string, patch: { mode?: ShotMode }) => void;
}

export function useEpisodeStoryboard({
  project,
  episode,
  nodes,
  edges,
  shotsById,
  queryClient,
  replaceCanvas,
  onUpdateShot,
}: UseEpisodeStoryboardArgs) {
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
      durationSec: number;
      shotCount?: number | null;
      modeStrategy: StoryboardModeStrategy;
      characterIds: string[];
      styleHint: string;
    }) => {
      if (!episode) throw new Error("未选择分集");
      const generated = await api.episodes.generateStoryboard(episode.id, data);
      updateCachedStoryboard(episode.id, generated);
      return generated;
    },
    [episode, updateCachedStoryboard]
  );

  const saveStoryboard = useCallback(
    async (storyboard: EpisodeStoryboard) => {
      if (!episode) throw new Error("未选择分集");
      const saved = await api.episodes.saveStoryboard(episode.id, storyboard);
      updateCachedStoryboard(episode.id, saved);
      return saved;
    },
    [episode, updateCachedStoryboard]
  );

  const uploadShotImage = useCallback(
    async (planShotId: string, file: File) => {
      if (!episode?.storyboard) return;
      const asset = await api.assets.upload(file);
      const targetPlan = episode.storyboard.shots.find(
        (s) => s.id === planShotId
      );
      if (!targetPlan) return;

      const nextStoryboard: EpisodeStoryboard = {
        ...episode.storyboard,
        shots: episode.storyboard.shots.map((s) =>
          s.id === planShotId
            ? { ...s, imageAssetId: asset.id, imageAssetUrl: asset.url }
            : s
        ),
        updatedAt: new Date().toISOString(),
      };
      await saveStoryboard(nextStoryboard);

      if (targetPlan.syncedShotId) {
        const res = upsertShotImageOnCanvas({
          shotId: targetPlan.syncedShotId,
          label: `镜 ${targetPlan.order} 首帧：${targetPlan.title}`,
          assetId: asset.id,
          assetUrl: asset.url,
          nodes,
          edges,
        });
        if (res.updated) {
          await replaceCanvas(res.nodes, res.edges);
          const shot = shotsById.get(targetPlan.syncedShotId);
          if (shot && !shot.modeManual && shot.mode !== "i2v") {
            onUpdateShot(shot.id, { mode: "i2v" });
          }
        }
      }
    },
    [episode, nodes, edges, shotsById, saveStoryboard, replaceCanvas, onUpdateShot]
  );

  const batchUploadImages = useCallback(
    async (files: File[]) => {
      if (!episode?.storyboard || files.length === 0) return;
      const plans = episode.storyboard.shots;
      const i2vPlans = plans.filter((s) => (s.mode ?? "i2v") !== "ref2va");
      const count = Math.min(files.length, i2vPlans.length);
      const uploadedByPlanId = new Map<
        string,
        { id: string; url: string; label: string; syncedShotId?: string | null }
      >();

      for (let i = 0; i < count; i++) {
        const plan = i2vPlans[i];
        const asset = await api.assets.upload(files[i]);
        uploadedByPlanId.set(plan.id, {
          id: asset.id,
          url: asset.url,
          label: `镜 ${plan.order} 首帧：${plan.title}`,
          syncedShotId: plan.syncedShotId,
        });
      }

      const nextStoryboard: EpisodeStoryboard = {
        ...episode.storyboard,
        shots: plans.map((s) => {
          const hit = uploadedByPlanId.get(s.id);
          return hit
            ? { ...s, imageAssetId: hit.id, imageAssetUrl: hit.url }
            : s;
        }),
        updatedAt: new Date().toISOString(),
      };
      await saveStoryboard(nextStoryboard);

      let curNodes = nodes;
      let curEdges = edges;
      let canvasChanged = false;
      const shotsToSwitchI2v: string[] = [];

      for (const hit of uploadedByPlanId.values()) {
        if (!hit.syncedShotId) continue;
        const res = upsertShotImageOnCanvas({
          shotId: hit.syncedShotId,
          label: hit.label,
          assetId: hit.id,
          assetUrl: hit.url,
          nodes: curNodes,
          edges: curEdges,
        });
        if (res.updated) {
          curNodes = res.nodes;
          curEdges = res.edges;
          canvasChanged = true;
          const shot = shotsById.get(hit.syncedShotId);
          if (shot && !shot.modeManual && shot.mode !== "i2v") {
            shotsToSwitchI2v.push(shot.id);
          }
        }
      }

      if (canvasChanged) {
        await replaceCanvas(curNodes, curEdges);
        for (const shotId of shotsToSwitchI2v) {
          onUpdateShot(shotId, { mode: "i2v" });
        }
      }
    },
    [episode, nodes, edges, shotsById, saveStoryboard, replaceCanvas, onUpdateShot]
  );

  const syncToCanvas = useCallback(
    async (mode: "replace" | "append") => {
      if (!project || !episode?.storyboard) return;
      const storyboard = episode.storyboard;
      const resolved = resolveDefaults(project, episode);

      if (mode === "replace" && episode.shots.length > 0) {
        await Promise.all(episode.shots.map((s) => api.shots.delete(s.id)));
      }

      const pairs: SyncedShotPair[] = [];
      for (const plan of storyboard.shots) {
        const isRef2va = (plan.mode ?? "i2v") === "ref2va";
        const inferredMode: ShotMode = isRef2va
          ? plan.characterIds.length > 0
            ? "ref2va"
            : "t2v"
          : plan.imageAssetId
            ? "i2v"
            : plan.characterIds.length > 0
              ? "ref2va"
              : "t2v";
        const created = await api.shots.create({
          episodeId: episode.id,
          name: `镜 ${plan.order}：${plan.title}`,
          prompt: plan.videoPrompt,
          subtitle: plan.subtitle ?? "",
          mode: inferredMode,
          modeManual: false,
          length: durationSecToFrames(plan.durationSec, resolved.fps),
        });
        pairs.push({ plan, shot: created });
      }

      const { nodes: nextNodes, edges: nextEdges } = buildStoryboardCanvasSync({
        mode,
        storyboard,
        pairs,
        existingNodes: nodes,
        existingEdges: edges,
      });

      const shotIdByPlanId = new Map(pairs.map((p) => [p.plan.id, p.shot.id]));
      const nextStoryboard: EpisodeStoryboard = {
        ...storyboard,
        shots: storyboard.shots.map((s) => ({
          ...s,
          syncedShotId: shotIdByPlanId.get(s.id) ?? s.syncedShotId ?? null,
        })),
        updatedAt: new Date().toISOString(),
      };

      await Promise.all([
        replaceCanvas(nextNodes, nextEdges),
        api.episodes.saveStoryboard(episode.id, nextStoryboard),
      ]);

      const nextShots =
        mode === "replace"
          ? pairs.map((p) => p.shot)
          : [...episode.shots, ...pairs.map((p) => p.shot)];

      queryClient.setQueryData<EpisodeDetail>(
        ["episode", episode.id],
        (prev) =>
          prev
            ? {
                ...prev,
                shots: nextShots,
                storyboard: nextStoryboard,
              }
            : prev
      );
    },
    [project, episode, nodes, edges, queryClient, replaceCanvas]
  );

  return {
    generateStoryboard,
    saveStoryboard,
    uploadShotImage,
    batchUploadImages,
    syncToCanvas,
  };
}
