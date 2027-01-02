import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  EnqueueFilter,
  EpisodeStoryboard,
  GenerationView,
  QueueSnapshot,
  Shot,
  ShotReviewStatus,
} from "@storyloom/shared";
import {
  DEFAULT_VIDEO_PARAMS,
  resolveDefaults,
} from "@storyloom/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { EpisodeStitchDialog } from "@/components/export/EpisodeStitchDialog";
import { PolishWorkspace } from "@/components/polish/PolishWorkspace";
import {
  computeEpisodeHeaderStats,
  type CanvasGraphLike,
  type EpisodeHeaderStatsValue,
} from "@/components/shared/EpisodeHeaderStats";
import { EpisodeStoryDialog } from "@/components/shared/EpisodeStoryDialog";
import { QueryErrorState } from "@/components/shared/QueryErrorState";
import { SceneBar } from "@/components/shared/SceneBar";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { StoryboardPlanner } from "@/components/storyboard/StoryboardPlanner";
import { toast } from "@/components/ui/toast";
import { useEpisodeCanvas } from "@/hooks/useEpisodeCanvas";
import { useEpisodeStoryboard } from "@/hooks/useEpisodeStoryboard";
import { useRegisterCommandContext } from "@/hooks/useCommandPaletteStore";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useReviewSceneCanvases } from "@/hooks/useReviewSceneCanvases";
import { QUEUE_KEY } from "@/hooks/useQueue";
import {
  bringFloatingPanelToFront,
  registerEnqueueAllHandler,
} from "@/hooks/useWorkspacePanels";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api } from "@/lib/api";
import { computeBatchEnqueueSummary } from "@/lib/batchEnqueue";
import { EpisodeCanvasStage } from "@/routes/EpisodeCanvasStage";
import { episodePath, type EpisodeView } from "@/routes/routes";

function summarizeSkipped(
  skipped: Array<{ shotName: string; reason: string }>
): string {
  if (skipped.length === 0) return "";
  if (skipped.length <= 3) {
    return skipped.map((s) => `${s.shotName}：${s.reason}`).join("\n");
  }
  const reasons = [...new Set(skipped.map((s) => s.reason))];
  return `${skipped.length} 个分镜未入队：${reasons.join("、")}`;
}

export function EpisodeWorkspaceRoute() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const params = useParams<{
    projectId: string;
    episodeId: string;
    view?: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const {
    projects,
    projectsLoading,
    characters,
    charactersById,
    activeProject,
    textModelConfigured,
    expandSidebar,
    confirm,
    projectActions,
    episodeActions,
    selectProjectCharacter,
  } = useWorkspaceContext();

  const episodeId = params.episodeId;
  const rawView = params.view ?? "canvas";
  const view: EpisodeView =
    rawView === "storyboard"
      ? "storyboard"
      : rawView === "review" || rawView === "polish"
        ? "review"
        : "canvas";

  const selectedNodeId = view === "canvas" ? searchParams.get("node") : null;
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(
    null
  );
  const [highlightNonce, setHighlightNonce] = useState(0);
  const [stitchOpen, setStitchOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);

  const bumpHighlight = useCallback(
    () => setHighlightNonce((n) => n + 1),
    []
  );
  const openStitch = useCallback(() => setStitchOpen(true), []);
  const openStory = useCallback(() => setStoryOpen(true), []);

  const setSearchParamsRef = useRef(setSearchParams);
  setSearchParamsRef.current = setSearchParams;

  const setSelectedNodeId = useCallback((nodeId: string | null) => {
    setSearchParamsRef.current(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nodeId) next.set("node", nodeId);
        else next.delete("node");
        return next;
      },
      { replace: true }
    );
  }, []);

  // Highlight & focus only when a cross-view jump (e.g. from Review) asked for it via
  // navigation state. Plain canvas selection also writes `?node=`, and must not re-fit the view.
  const highlightNodeFromJump = Boolean(
    (location.state as { highlightNode?: boolean } | null)?.highlightNode
  );
  useEffect(() => {
    if (view === "canvas" && selectedNodeId && highlightNodeFromJump) {
      setHighlightedNodeId(selectedNodeId);
      setHighlightNonce((n) => n + 1);
      bringFloatingPanelToFront("inspector");
      // Consume the flag so later selections on this history entry don't re-trigger it.
      navigate(
        { pathname: location.pathname, search: location.search },
        { replace: true, state: null }
      );
    } else if (view !== "canvas") {
      setHighlightedNodeId(null);
    }
  }, [
    view,
    selectedNodeId,
    highlightNodeFromJump,
    navigate,
    location.pathname,
    location.search,
  ]);

  const episodeQuery = useQuery({
    queryKey: ["episode", episodeId],
    queryFn: () => api.episodes.get(episodeId!),
    enabled: Boolean(episodeId),
  });
  const activeEpisode = episodeQuery.data ?? null;

  const scenes = activeEpisode?.scenes ?? [];
  const sceneParam = searchParams.get("scene");
  const activeScene = useMemo(() => {
    if (scenes.length === 0) return null;
    if (sceneParam) {
      const matched = scenes.find((s) => s.id === sceneParam);
      if (matched) return matched;
    }
    return scenes[0];
  }, [scenes, sceneParam]);

  // In review mode, null means "all scenes" (整集连播) and follows URL ?scene=.
  const reviewSceneId = useMemo(() => {
    if (scenes.length <= 1 || !sceneParam) return null;
    return scenes.some((s) => s.id === sceneParam) ? sceneParam : null;
  }, [scenes, sceneParam]);

  const setActiveSceneId = useCallback(
    (nextId: string | null) => {
      setSearchParamsRef.current(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextId) next.set("scene", nextId);
          else next.delete("scene");
          if (view === "canvas") next.delete("node");
          if (view === "review") next.delete("shot");
          return next;
        },
        { replace: true }
      );
    },
    [view]
  );

  // Scope canvas & storyboard views to the selected scene when multiple scenes exist.
  const scopedEpisode = useMemo(() => {
    if (!activeEpisode || !activeScene || scenes.length <= 1) {
      return activeEpisode;
    }
    return {
      ...activeEpisode,
      canvas: activeScene.canvas,
      shots: activeEpisode.shots.filter((s) => s.sceneId === activeScene.id),
      updatedAt: activeScene.updatedAt,
    };
  }, [activeEpisode, activeScene, scenes.length]);

  const reviewEpisode = useMemo(() => {
    if (!activeEpisode || !reviewSceneId || scenes.length <= 1) {
      return activeEpisode;
    }
    const sc = scenes.find((s) => s.id === reviewSceneId);
    if (!sc) return activeEpisode;
    return {
      ...activeEpisode,
      canvas: sc.canvas,
      shots: activeEpisode.shots.filter((s) => s.sceneId === sc.id),
    };
  }, [activeEpisode, reviewSceneId, scenes]);

  const generationsQuery = useQuery({
    queryKey: ["generations", episodeId],
    queryFn: () => api.generations.list(episodeId!),
    enabled: Boolean(episodeId),
  });
  const generationsByShotId = useMemo(() => {
    const map = new Map<string, GenerationView[]>();
    for (const g of generationsQuery.data ?? []) {
      map.set(g.shotId, [...(map.get(g.shotId) ?? []), g]);
    }
    return map;
  }, [generationsQuery.data]);

  const shotsById = useMemo(
    () =>
      new Map<string, Shot>((activeEpisode?.shots ?? []).map((s) => [s.id, s])),
    [activeEpisode]
  );

  const canvas = useEpisodeCanvas({
    episode: scopedEpisode,
    activeSceneId: scenes.length > 1 ? (activeScene?.id ?? null) : null,
    shotsById,
    onCreateShot: episodeActions.createShot,
    onUpdateShot: episodeActions.updateShot,
    onDeleteShot: episodeActions.deleteShot,
  });

  const reviewCanvas = useReviewSceneCanvases({
    activeEpisode,
    scenes,
    activeSceneId: activeScene?.id ?? null,
    canvas,
    shotsById,
    queryClient,
    onUpdateShot: episodeActions.updateShot,
  });

  const storyboard = useEpisodeStoryboard({
    project: activeProject,
    episode: scopedEpisode,
    charactersById,
    nodes: canvas.nodes,
    edges: canvas.edges,
    shotsById,
    queryClient,
    replaceCanvas: canvas.replaceCanvas,
    onUpdateShot: episodeActions.updateShot,
  });

  const saveStatusRef = useRef(canvas.saveStatus);
  saveStatusRef.current = canvas.saveStatus;

  const handleEnqueue = useCallback(
    async (input: {
      shotIds?: string[];
      episodeId?: string;
      sceneId?: string;
      filter?: EnqueueFilter;
      statuses?: ShotReviewStatus[];
      note?: string;
    }) => {
      for (
        let i = 0;
        i < 50 &&
        saveStatusRef.current !== "saved" &&
        saveStatusRef.current !== "error";
        i++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (saveStatusRef.current === "error") {
        toast.add({
          type: "error",
          title: "画布尚未保存成功",
          description: "请先点击顶部「重试」保存画布后再加入队列。",
        });
        return;
      }
      try {
        const res = await api.queue.enqueue(input);
        const sessStatus =
          queryClient.getQueryData<QueueSnapshot>(QUEUE_KEY)?.session?.status;
        const queuedHint =
          sessStatus === "ready" || sessStatus === "rendering"
            ? "正在当前 Session 上自动渲染"
            : sessStatus === "creating"
              ? "Session 就绪后将自动开始渲染"
              : "请先在底部点击「创建 Session」申请 GPU";
        const skippedText = summarizeSkipped(res.skipped);
        if (res.queued.length > 0) {
          toast.add({
            type: "success",
            title: `已加入队列 ${res.queued.length} 个分镜`,
            description: [queuedHint, skippedText].filter(Boolean).join("\n"),
          });
        } else {
          toast.add({
            type: "warning",
            title: "没有可加入队列的分镜",
            description: skippedText || undefined,
          });
        }
        void queryClient.invalidateQueries({ queryKey: ["queue"] });
        void queryClient.invalidateQueries({ queryKey: ["generations"] });
      } catch (err) {
        toast.add({
          type: "error",
          title: "入队失败",
          description: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [queryClient]
  );

  useEffect(() => {
    if (!activeEpisode) {
      registerEnqueueAllHandler(null);
      return;
    }
    registerEnqueueAllHandler(
      () => void handleEnqueue({ episodeId: activeEpisode.id })
    );
    return () => registerEnqueueAllHandler(null);
  }, [activeEpisode, handleEnqueue]);

  const canvasCharacterIds = useMemo(
    () =>
      Array.from(
        new Set(
          canvas.nodes
            .filter((n) => n.type === "character")
            .map((n) => n.data.characterId)
        )
      ),
    [canvas.nodes]
  );

  const handleSaveStory = useCallback(
    async (story: string) => {
      if (!activeEpisode) return;
      const base = activeEpisode.storyboard;
      const next: EpisodeStoryboard = {
        story,
        durationSec: base?.durationSec ?? null,
        shotCount: base?.shotCount ?? null,
        modeStrategy: base?.modeStrategy ?? "i2v",
        keyframeStrategy: base?.keyframeStrategy ?? "balanced",
        longTakeStrategy: base?.longTakeStrategy ?? "auto",
        characterIds: base?.characterIds ?? canvasCharacterIds,
        characterImageMap: base?.characterImageMap ?? {},
        characterStylingMap: base?.characterStylingMap,
        projectAssetIds: base?.projectAssetIds,
        projectAssetImageMap: base?.projectAssetImageMap,
        styleHint: base?.styleHint ?? "",
        shots: [],
        updatedAt: new Date().toISOString(),
      };
      await storyboard.saveStoryboard(next);
    },
    [activeEpisode, canvasCharacterIds, storyboard]
  );

  useHotkeys(
    [
      {
        key: "s",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => setStoryOpen(true),
      },
    ],
    { scope: "global", enabled: Boolean(activeEpisode) }
  );

  const videoDefaults = useMemo(() => {
    const resolved = activeProject
      ? resolveDefaults(activeProject, activeEpisode)
      : null;
    return {
      width: resolved?.width ?? DEFAULT_VIDEO_PARAMS.width,
      height: resolved?.height ?? DEFAULT_VIDEO_PARAMS.height,
      fps: resolved?.fps ?? 24,
      length: resolved?.length ?? 0,
    };
  }, [activeProject, activeEpisode]);

  const characterRefsContext = useMemo(
    () => ({
      projectCast: activeProject?.cast ?? null,
      episodeStoryboard: activeEpisode?.storyboard ?? null,
    }),
    [activeProject?.cast, activeEpisode?.storyboard]
  );

  const liveCanvasGraph = useMemo<CanvasGraphLike>(
    () => ({ nodes: canvas.nodes, edges: canvas.edges }),
    [canvas.nodes, canvas.edges]
  );

  const fullEpisodeStats = useMemo(() => {
    if (!activeEpisode) return null;
    const canvases: CanvasGraphLike[] =
      scenes.length > 0
        ? scenes.map((sc) =>
            activeScene && sc.id === activeScene.id
              ? liveCanvasGraph
              : {
                  nodes: sc.canvas.nodes as CanvasGraphLike["nodes"],
                  edges: sc.canvas.edges,
                }
          )
        : [liveCanvasGraph];
    return computeEpisodeHeaderStats({
      shots: activeEpisode.shots,
      canvases,
      generationsByShotId,
      defaultFps: videoDefaults.fps,
      defaultLength: videoDefaults.length,
    });
  }, [
    activeEpisode,
    scenes,
    activeScene,
    liveCanvasGraph,
    generationsByShotId,
    videoDefaults.fps,
    videoDefaults.length,
  ]);

  const scopedHeaderStats = useMemo<EpisodeHeaderStatsValue | null>(() => {
    if (!activeEpisode || !fullEpisodeStats) return null;
    if (scenes.length <= 1 || !activeScene || !scopedEpisode) {
      return { current: fullEpisodeStats };
    }
    const current = computeEpisodeHeaderStats({
      shots: scopedEpisode.shots,
      canvases: [liveCanvasGraph],
      generationsByShotId,
      defaultFps: videoDefaults.fps,
      defaultLength: videoDefaults.length,
    });
    return {
      current,
      total: fullEpisodeStats,
      scopeLabel: "本场",
    };
  }, [
    activeEpisode,
    fullEpisodeStats,
    scenes.length,
    activeScene,
    scopedEpisode,
    liveCanvasGraph,
    generationsByShotId,
    videoDefaults.fps,
    videoDefaults.length,
  ]);

  const reviewHeaderStats = useMemo<EpisodeHeaderStatsValue | null>(() => {
    if (!activeEpisode || !fullEpisodeStats) return null;
    if (scenes.length <= 1 || !reviewSceneId || !reviewEpisode) {
      return { current: fullEpisodeStats };
    }
    const targetCanvas = reviewCanvas.reviewSceneCanvases.get(reviewSceneId);
    const current = computeEpisodeHeaderStats({
      shots: reviewEpisode.shots,
      canvases: targetCanvas ? [targetCanvas] : [liveCanvasGraph],
      generationsByShotId,
      defaultFps: videoDefaults.fps,
      defaultLength: videoDefaults.length,
    });
    return {
      current,
      total: fullEpisodeStats,
      scopeLabel: "本场",
    };
  }, [
    activeEpisode,
    fullEpisodeStats,
    scenes.length,
    reviewSceneId,
    reviewEpisode,
    reviewCanvas.reviewSceneCanvases,
    liveCanvasGraph,
    generationsByShotId,
    videoDefaults.fps,
    videoDefaults.length,
  ]);

  useRegisterCommandContext(
    "episode",
    () => {
      if (!activeProject || !activeEpisode) return null;
      const targetShots =
        view === "review"
          ? (reviewEpisode?.shots ?? activeEpisode.shots)
          : (scopedEpisode?.shots ?? activeEpisode.shots);
      const summary = computeBatchEnqueueSummary(
        targetShots,
        generationsByShotId
      );
      return {
        projectId: activeProject.id,
        episodeId: activeEpisode.id,
        episodeName: activeEpisode.name,
        view,
        scenes: scenes.map((s, idx) => ({
          id: s.id,
          name: s.title || `第 ${idx + 1} 场`,
        })),
        activeSceneId:
          view === "review" ? reviewSceneId : (activeScene?.id ?? null),
        reviewSceneId,
        shotCount: targetShots.length,
        batchEnqueueOptions: summary.options,
        primaryBatchFilter: summary.primary.filter,
        switchView: (nextView) => {
          const sceneForTarget =
            scenes.length > 1
              ? (view === "review"
                  ? (reviewSceneId ?? activeScene?.id)
                  : activeScene?.id) ?? null
              : null;
          navigate(
            episodePath(
              activeProject.id,
              activeEpisode.id,
              nextView,
              null,
              sceneForTarget
            )
          );
        },
        selectScene: setActiveSceneId,
        openStory,
        openStitch,
        enqueueBatch: (filter) => {
          if (view === "review" && reviewSceneId) {
            void handleEnqueue({ sceneId: reviewSceneId, filter });
          } else {
            void handleEnqueue({ episodeId: activeEpisode.id, filter });
          }
        },
      };
    },
    Boolean(activeProject && activeEpisode)
  );

  if (rawView === "polish" && params.projectId && episodeId) {
    return (
      <Navigate
        to={episodePath(params.projectId, episodeId, "review")}
        replace
      />
    );
  }

  if (episodeQuery.isError) {
    return (
      <QueryErrorState
        title="加载分集数据失败"
        error={episodeQuery.error}
        onRetry={() => void episodeQuery.refetch()}
      />
    );
  }

  const isEpisodeLoading =
    projectsLoading || (Boolean(episodeId) && episodeQuery.isPending);

  const renderLoading = (label: string) => (
    <div
      role="status"
      aria-live="polite"
      className="relative flex flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center"
    >
      <SidebarExpandButton className="absolute left-4 top-4" />
      <Loader2 className="size-5 animate-spin text-primary" />
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  );

  if (!activeProject) {
    if (isEpisodeLoading) return renderLoading("加载项目中...");
    return (
      <div className="relative flex flex-1 flex-col items-center justify-center gap-2 bg-muted/20 p-8 text-center">
        <SidebarExpandButton className="absolute left-4 top-4" />
        <p className="text-sm font-medium">未找到该项目或分集</p>
        <p className="text-xs text-muted-foreground">
          请从左侧切换其他项目，或前往项目大厅新建项目。
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {activeEpisode && (
        <SceneBar
          episodeId={activeEpisode.id}
          episodeStory={activeEpisode.storyboard?.story ?? ""}
          scenes={scenes}
          shots={activeEpisode.shots}
          activeSceneId={
            view === "review" ? reviewSceneId : (activeScene?.id ?? null)
          }
          showAllOption={view === "review"}
          textModelConfigured={textModelConfigured}
          onSelectScene={setActiveSceneId}
          onEnqueueScene={(sceneId) =>
            void handleEnqueue({ sceneId, filter: "unrendered" })
          }
          onChanged={(nextId) => {
            void queryClient.invalidateQueries({
              queryKey: ["episode", activeEpisode.id],
            });
            if (nextId) setActiveSceneId(nextId);
          }}
        />
      )}
      <div className="flex-1 min-h-0 relative flex flex-col">
      {view === "review" ? (
        activeEpisode && reviewEpisode ? (
          <PolishWorkspace
            project={activeProject}
            episode={reviewEpisode}
            headerStats={reviewHeaderStats}
            nodes={canvas.nodes}
            edges={canvas.edges}
            sceneCanvases={reviewCanvas.reviewSceneCanvases}
            scenes={scenes}
            showSceneDividers={scenes.length > 1 && reviewSceneId === null}
            charactersById={charactersById}
            characterRefsContext={characterRefsContext}
            generationsByShotId={generationsByShotId}
            textModelConfigured={textModelConfigured}
            onOpenCanvas={(targetSceneId) =>
              navigate(
                episodePath(
                  activeProject.id,
                  activeEpisode.id,
                  "canvas",
                  null,
                  scenes.length > 1
                    ? (reviewSceneId ?? targetSceneId ?? activeScene?.id)
                    : null
                )
              )
            }
            onJumpToCanvasNode={(nodeId, targetSceneId) =>
              navigate(
                episodePath(
                  activeProject.id,
                  activeEpisode.id,
                  "canvas",
                  nodeId,
                  scenes.length > 1
                    ? (targetSceneId ?? reviewSceneId ?? activeScene?.id)
                    : null
                ),
                { state: { highlightNode: true } }
              )
            }
            onOpenStoryboard={(targetSceneId) =>
              navigate(
                episodePath(
                  activeProject.id,
                  activeEpisode.id,
                  "storyboard",
                  null,
                  scenes.length > 1
                    ? (reviewSceneId ?? targetSceneId ?? activeScene?.id)
                    : null
                )
              )
            }
            onInspectEpisode={(targetSceneId) =>
              navigate(
                episodePath(
                  activeProject.id,
                  activeEpisode.id,
                  "canvas",
                  null,
                  scenes.length > 1
                    ? (reviewSceneId ?? targetSceneId ?? activeScene?.id)
                    : null
                )
              )
            }
            onOpenStory={openStory}
            onOpenStitch={() => setStitchOpen(true)}
            onUpdateShot={episodeActions.updateShot}
            onAcceptShotVersion={episodeActions.acceptShotVersion}
            onUpdateGeneration={episodeActions.updateGeneration}
            onPurgeDiscarded={episodeActions.purgeDiscarded}
            onSelectActiveVersion={reviewCanvas.selectActiveVersion}
            onEnqueueEpisode={(filter) =>
              void handleEnqueue(
                reviewSceneId
                  ? { sceneId: reviewSceneId, filter }
                  : { episodeId: activeEpisode.id, filter }
              )
            }
            onEnqueueShot={(shotId) => void handleEnqueue({ shotIds: [shotId] })}
            onUpdateImageNodeData={reviewCanvas.updateImageNodeData}
            onRemoveKeyframeSlot={reviewCanvas.removeKeyframeSlot}
          />
        ) : (
          renderLoading("加载审片中...")
        )
      ) : view === "storyboard" ? (
        activeEpisode && scopedEpisode ? (
          <StoryboardPlanner
            project={activeProject}
            episode={scopedEpisode}
            headerStats={scopedHeaderStats}
            shotPlans={storyboard.shotPlans}
            characters={characters}
            charactersById={charactersById}
            generationsByShotId={generationsByShotId}
            canvasCharacterIds={canvasCharacterIds}
            textModelConfigured={textModelConfigured}
            onBackToCanvas={() =>
              navigate(
                episodePath(
                  activeProject.id,
                  activeEpisode.id,
                  "canvas",
                  null,
                  scenes.length > 1 ? activeScene?.id : null
                )
              )
            }
            onOpenPolish={() =>
              navigate(
                episodePath(
                  activeProject.id,
                  activeEpisode.id,
                  "review",
                  null,
                  scenes.length > 1 ? activeScene?.id : null
                )
              )
            }
            onInspectEpisode={() =>
              navigate(
                episodePath(
                  activeProject.id,
                  activeEpisode.id,
                  "canvas",
                  null,
                  scenes.length > 1 ? activeScene?.id : null
                )
              )
            }
            onOpenStory={openStory}
            onOpenStitch={() => setStitchOpen(true)}
            onGenerateStoryboard={storyboard.generateStoryboard}
            onSaveStoryboard={storyboard.saveStoryboard}
            onUpdateShotPlan={storyboard.updateShotPlan}
            onAddShot={storyboard.addShot}
            onDeleteShot={storyboard.deleteShot}
            onMoveShot={storyboard.moveShot}
            onUploadShotImage={storyboard.uploadShotImage}
            onClearShotImage={storyboard.clearShotImage}
            onBatchUploadImages={storyboard.batchUploadImages}
            onEnqueueEpisode={(filter) =>
              void handleEnqueue({ episodeId: activeEpisode.id, filter })
            }
            onAddProjectCharacters={projectActions.addProjectCharacters}
            onCreateCharacter={projectActions.createCharacter}
          />
        ) : (
          renderLoading("加载分镜中...")
        )
      ) : (
        <EpisodeCanvasStage
          projects={projects}
          activeProject={activeProject}
          activeEpisode={scopedEpisode}
          activeSceneId={scenes.length > 1 ? (activeScene?.id ?? null) : null}
          headerStats={scopedHeaderStats}
          episodeId={episodeId}
          isEpisodePending={episodeQuery.isPending}
          charactersById={charactersById}
          shotsById={shotsById}
          generationsByShotId={generationsByShotId}
          characterRefsContext={characterRefsContext}
          videoDefaults={videoDefaults}
          textModelConfigured={textModelConfigured}
          canvas={canvas}
          selectedNodeId={selectedNodeId}
          setSelectedNodeId={setSelectedNodeId}
          highlightedNodeId={highlightedNodeId}
          setHighlightedNodeId={setHighlightedNodeId}
          highlightNonce={highlightNonce}
          bumpHighlight={bumpHighlight}
          expandSidebar={expandSidebar}
          confirm={confirm}
          projectActions={projectActions}
          episodeActions={episodeActions}
          selectProjectCharacter={selectProjectCharacter}
          onEnqueue={handleEnqueue}
          onOpenStory={openStory}
          onOpenStitch={openStitch}
        />
      )}

      {activeEpisode && (
        <>
          <EpisodeStoryDialog
            open={storyOpen}
            onOpenChange={setStoryOpen}
            project={activeProject}
            episode={activeEpisode}
            onSaveStory={handleSaveStory}
          />
          <EpisodeStitchDialog
            open={stitchOpen}
            onOpenChange={setStitchOpen}
            episode={activeEpisode}
            generations={generationsQuery.data ?? []}
            projectDefaults={activeProject.defaults ?? null}
            defaultWidth={videoDefaults.width}
            defaultHeight={videoDefaults.height}
            textModelConfigured={textModelConfigured}
            onStitched={() => {
              void queryClient.invalidateQueries({
                queryKey: ["episode", activeEpisode.id],
              });
              void queryClient.invalidateQueries({ queryKey: ["projects"] });
            }}
          />
        </>
      )}
      </div>
    </div>
  );
}
