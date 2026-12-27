import { useCallback } from "react";
import type {
  ShotKeyframePrompt,
  ShotMode,
  ShotReviewStatus,
  VideoDefaults,
} from "@storyloom/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import type { ConfirmOptions } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { api, type EpisodeDetail, type ProjectWithEpisodes } from "@/lib/api";
import { ACTIVE_EPISODE_KEY, episodePath } from "@/routes/routes";

export interface ShotUpdatePatch {
  sortOrder?: number;
  name?: string;
  imagePrompt?: string;
  keyframePrompts?: ShotKeyframePrompt[];
  prompt?: string;
  subtitle?: string;
  mode?: ShotMode;
  modeManual?: boolean;
  seed?: number;
  seedLocked?: boolean;
  continueFromPrev?: boolean;
  length?: number | null;
  reviewStatus?: ShotReviewStatus;
  reviewNote?: string;
  touchReview?: boolean;
}

interface UseEpisodeActionsArgs {
  projects: ProjectWithEpisodes[];
  activeEpisodeId: string | null;
  routeProjectId?: string;
  routeEpisodeId?: string;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  setLastEpisodeId: (id: string | null) => void;
}

export function useEpisodeActions({
  projects,
  activeEpisodeId,
  routeProjectId,
  routeEpisodeId,
  confirm,
  setLastEpisodeId,
}: UseEpisodeActionsArgs) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const createEpisode = useCallback(
    async (projectId: string, name: string) => {
      const created = await api.episodes.create(projectId, { name });
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setLastEpisodeId(created.id);
      localStorage.setItem(ACTIVE_EPISODE_KEY, created.id);
      navigate(episodePath(projectId, created.id, "canvas"));
    },
    [navigate, queryClient, setLastEpisodeId]
  );

  const updateEpisode = useCallback(
    (
      id: string,
      patch: { name?: string; defaults?: VideoDefaults; archived?: boolean }
    ) => {
      void api.episodes.update(id, patch).then(() => {
        void queryClient.invalidateQueries({ queryKey: ["projects"] });
        void queryClient.invalidateQueries({ queryKey: ["episode", id] });
      });
    },
    [queryClient]
  );

  const archiveEpisode = useCallback(
    async (episodeId: string, archived: boolean) => {
      await api.episodes.update(episodeId, { archived });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["episode", episodeId] }),
      ]);
      if (archived && activeEpisodeId === episodeId) {
        setLastEpisodeId(null);
        localStorage.removeItem(ACTIVE_EPISODE_KEY);
        navigate("/projects", { replace: true });
      }
    },
    [activeEpisodeId, navigate, queryClient, setLastEpisodeId]
  );

  const deleteEpisode = useCallback(
    async (episodeId: string) => {
      const epName =
        projects.flatMap((p) => p.episodes).find((e) => e.id === episodeId)
          ?.name ?? episodeId;
      const ok = await confirm({
        title: "删除分集",
        description: `确定要永久删除分集「${epName}」及其画布、分镜和生成记录吗？此操作不可撤销。`,
        confirmLabel: "确认删除",
      });
      if (!ok) return;
      await api.episodes.delete(episodeId);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      if (activeEpisodeId === episodeId) {
        setLastEpisodeId(null);
        localStorage.removeItem(ACTIVE_EPISODE_KEY);
        if (routeEpisodeId === episodeId) {
          navigate(
            routeProjectId ? `/projects/${routeProjectId}` : "/projects",
            { replace: true }
          );
        }
      }
    },
    [
      activeEpisodeId,
      confirm,
      navigate,
      projects,
      queryClient,
      routeEpisodeId,
      routeProjectId,
      setLastEpisodeId,
    ]
  );

  const exportEpisodeBundle = useCallback(
    (episodeId: string, episodeName: string) => {
      void api.episodes
        .exportBundle(episodeId, episodeName)
        .then(({ filename }) => {
          toast.add({
            type: "success",
            title: `已导出分集包：${filename}`,
          });
        })
        .catch((err) => {
          toast.add({
            type: "error",
            title: "导出分集包失败",
            description: err instanceof Error ? err.message : String(err),
          });
        });
    },
    []
  );

  const importEpisodeBundle = useCallback(
    async (projectId: string, file: File) => {
      try {
        const result = await api.episodes.importBundle(projectId, file);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["projects"] }),
          queryClient.invalidateQueries({ queryKey: ["characters"] }),
        ]);
        const { summary, episode } = result;
        const details: string[] = [
          `${summary.shotsCreated} 个镜头`,
          `${summary.assetsImported} 张图片`,
        ];
        if (summary.charactersCreated.length > 0) {
          details.push(`新建角色：${summary.charactersCreated.join("、")}`);
        }
        if (summary.charactersReused.length > 0) {
          details.push(`复用角色：${summary.charactersReused.join("、")}`);
        }
        toast.add({
          type: "success",
          title: `已导入分集「${summary.episodeName}」`,
          description: details.join(" · "),
        });
        setLastEpisodeId(episode.id);
        localStorage.setItem(ACTIVE_EPISODE_KEY, episode.id);
        navigate(episodePath(projectId, episode.id, "canvas"));
      } catch (err) {
        toast.add({
          type: "error",
          title: "导入分集包失败",
          description: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [navigate, queryClient, setLastEpisodeId]
  );

  const createShot = useCallback(
    async (episodeId: string) => {
      const created = await api.shots.create({ episodeId });
      queryClient.setQueryData<EpisodeDetail>(
        ["episode", episodeId],
        (prev) => (prev ? { ...prev, shots: [...prev.shots, created] } : prev)
      );
      return created;
    },
    [queryClient]
  );

  const updateShot = useCallback(
    (shotId: string, patch: ShotUpdatePatch) => {
      const optimisticPatch = {
        ...patch,
        ...(patch.reviewStatus !== undefined || patch.touchReview
          ? { reviewUpdatedAt: new Date().toISOString() }
          : {}),
      };
      if (activeEpisodeId) {
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisodeId],
          (prev) =>
            prev
              ? {
                  ...prev,
                  shots: prev.shots.map((s) =>
                    s.id === shotId ? { ...s, ...optimisticPatch } : s
                  ),
                }
              : prev
        );
      }
      void api.shots.update(shotId, patch).then((updated) => {
        if (!activeEpisodeId) return;
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisodeId],
          (prev) =>
            prev
              ? {
                  ...prev,
                  shots: prev.shots.map((s) =>
                    s.id === shotId ? updated : s
                  ),
                }
              : prev
        );
      });
    },
    [activeEpisodeId, queryClient]
  );

  const deleteShot = useCallback(
    async (shotId: string) => {
      if (activeEpisodeId) {
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisodeId],
          (prev) =>
            prev
              ? { ...prev, shots: prev.shots.filter((s) => s.id !== shotId) }
              : prev
        );
      }
      await api.shots.delete(shotId);
    },
    [activeEpisodeId, queryClient]
  );

  const acceptShotVersion = useCallback(
    async (shotId: string, generationId: string) => {
      const res = await api.shots.acceptVersion(shotId, {
        generationId,
        discardOthers: true,
      });
      if (activeEpisodeId) {
        void queryClient.invalidateQueries({
          queryKey: ["episode", activeEpisodeId],
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["generations"] });
      return res;
    },
    [activeEpisodeId, queryClient]
  );

  const updateGeneration = useCallback(
    async (
      generationId: string,
      patch: { note?: string; discarded?: boolean }
    ) => {
      await api.generations.update(generationId, patch);
      void queryClient.invalidateQueries({ queryKey: ["generations"] });
      if (patch.discarded !== undefined && activeEpisodeId) {
        void queryClient.invalidateQueries({
          queryKey: ["episode", activeEpisodeId],
        });
      }
    },
    [activeEpisodeId, queryClient]
  );

  const purgeDiscarded = useCallback(async () => {
    const res = await api.generations.purgeDiscarded(
      activeEpisodeId ? { episodeId: activeEpisodeId } : {}
    );
    void queryClient.invalidateQueries({ queryKey: ["generations"] });
    return res;
  }, [activeEpisodeId, queryClient]);

  const deleteGeneration = useCallback(
    async (generationId: string) => {
      await api.generations.delete(generationId);
      void queryClient.invalidateQueries({ queryKey: ["generations"] });
      void queryClient.invalidateQueries({ queryKey: ["queue"] });
    },
    [queryClient]
  );

  return {
    createEpisode,
    updateEpisode,
    archiveEpisode,
    deleteEpisode,
    exportEpisodeBundle,
    importEpisodeBundle,
    createShot,
    updateShot,
    deleteShot,
    acceptShotVersion,
    updateGeneration,
    purgeDiscarded,
    deleteGeneration,
  };
}
