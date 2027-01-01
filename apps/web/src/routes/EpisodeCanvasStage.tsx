import { useCallback, useMemo, useRef, useState } from "react";
import type {
  Character,
  EnqueueFilter,
  GenerationView,
  ProjectAsset,
  Shot,
  ShotReviewStatus,
} from "@storyloom/shared";
import {
  collectStoryboardProjectAssetIds,
  pickProjectAssetImage,
} from "@storyloom/shared";
import { useQuery } from "@tanstack/react-query";
import { ReactFlowProvider } from "@xyflow/react";
import { useNavigate } from "react-router";
import {
  CanvasProvider,
  type CanvasReviewFilter,
} from "@/components/canvas/CanvasContext";
import { StoryCanvas } from "@/components/canvas/StoryCanvas";
import type { EpisodeHeaderStatsValue } from "@/components/shared/EpisodeHeaderStats";
import { VIRTUAL_ASSET_PREFIX } from "@/components/canvas/nodes/ProjectAssetNode";
import { InspectorPanel } from "@/components/inspector/InspectorPanel";
import type { ConfirmOptions } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import type { useEpisodeActions } from "@/hooks/useEpisodeActions";
import type { useEpisodeCanvas } from "@/hooks/useEpisodeCanvas";
import { useHotkeys } from "@/hooks/useHotkeys";
import type { useProjectActions } from "@/hooks/useProjectActions";
import { bringFloatingPanelToFront } from "@/hooks/useWorkspacePanels";
import { api, type EpisodeDetail, type ProjectWithEpisodes } from "@/lib/api";
import { arrangeCanvasNodes } from "@/lib/arrangeCanvas";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { episodePath } from "@/routes/routes";
import type { SelectionTarget } from "@/types/canvas";

interface EpisodeCanvasStageProps {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes;
  activeEpisode: EpisodeDetail | null;
  activeSceneId?: string | null;
  headerStats?: EpisodeHeaderStatsValue | null;
  episodeId?: string;
  isEpisodePending: boolean;
  charactersById: Map<string, Character>;
  shotsById: Map<string, Shot>;
  generationsByShotId: Map<string, GenerationView[]>;
  characterRefsContext: ResolveNodeImagesContext;
  videoDefaults: { width: number; height: number; fps: number; length: number };
  textModelConfigured: boolean;
  canvas: ReturnType<typeof useEpisodeCanvas>;
  selectedNodeId: string | null;
  setSelectedNodeId: (nodeId: string | null) => void;
  highlightedNodeId: string | null;
  setHighlightedNodeId: (nodeId: string | null) => void;
  highlightNonce: number;
  bumpHighlight: () => void;
  expandSidebar: () => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  projectActions: ReturnType<typeof useProjectActions>;
  episodeActions: ReturnType<typeof useEpisodeActions>;
  selectProjectCharacter: (projectId: string, characterId: string) => void;
  onEnqueue: (input: {
    shotIds?: string[];
    episodeId?: string;
    filter?: EnqueueFilter;
  }) => Promise<void>;
  onOpenStory: () => void;
  onOpenStitch: () => void;
}

const EMPTY_SHOTS: Shot[] = [];

export function EpisodeCanvasStage({
  projects,
  activeProject,
  activeEpisode,
  activeSceneId = null,
  headerStats = null,
  episodeId,
  isEpisodePending,
  charactersById,
  shotsById,
  generationsByShotId,
  characterRefsContext,
  videoDefaults,
  textModelConfigured,
  canvas,
  selectedNodeId,
  setSelectedNodeId,
  highlightedNodeId,
  setHighlightedNodeId,
  highlightNonce,
  bumpHighlight,
  expandSidebar,
  confirm,
  projectActions,
  episodeActions,
  selectProjectCharacter,
  onEnqueue,
  onOpenStory,
  onOpenStitch,
}: EpisodeCanvasStageProps) {
  const navigate = useNavigate();
  const [episodeInspectorOpen, setEpisodeInspectorOpen] = useState(false);
  const [canvasReviewFilter, setCanvasReviewFilter] =
    useState<CanvasReviewFilter>("all");

  const projectAssetsQuery = useQuery({
    queryKey: ["projectAssets", activeProject.id],
    queryFn: () => api.projectAssets.list(activeProject.id),
  });

  const projectAssetsById = useMemo(
    () =>
      new Map<string, ProjectAsset>(
        (projectAssetsQuery.data ?? []).map((a) => [a.id, a])
      ),
    [projectAssetsQuery.data]
  );

  const canvasProjectAssets = useMemo(() => {
    const allAssets = projectAssetsQuery.data ?? [];
    if (!activeEpisode || allAssets.length === 0) return [];
    const sbIds = activeEpisode.storyboard
      ? collectStoryboardProjectAssetIds(activeEpisode.storyboard)
      : [];
    const shotIds = activeEpisode.shots.flatMap((s) => s.projectAssetIds ?? []);
    const orderedIds = Array.from(new Set([...sbIds, ...shotIds]));
    const imageMap = activeEpisode.storyboard?.projectAssetImageMap;
    return orderedIds
      .map((id) => projectAssetsById.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .map((asset) => {
        const picked = pickProjectAssetImage(asset, imageMap?.[asset.id]);
        return {
          projectAssetId: asset.id,
          name: asset.name,
          kind: asset.kind,
          summary: asset.description || undefined,
          imageUrl: picked?.assetUrl,
          imageLabel: picked?.label,
        };
      });
  }, [activeEpisode, projectAssetsQuery.data, projectAssetsById]);

  const isSelectedVirtualAsset = Boolean(
    selectedNodeId &&
      selectedNodeId.startsWith(VIRTUAL_ASSET_PREFIX) &&
      canvasProjectAssets.some(
        (a) => `${VIRTUAL_ASSET_PREFIX}${a.projectAssetId}` === selectedNodeId
      )
  );
  const hasSelectedCanvasNode = Boolean(
    (selectedNodeId && canvas.nodes.some((n) => n.id === selectedNodeId)) ||
      isSelectedVirtualAsset
  );
  const inspectorOpen = hasSelectedCanvasNode || episodeInspectorOpen;

  useHotkeys(
    [
      {
        key: "Escape",
        enabled: inspectorOpen,
        handler: () => {
          setSelectedNodeId(null);
          setEpisodeInspectorOpen(false);
        },
      },
      {
        key: (e) =>
          (e.metaKey || e.ctrlKey) &&
          !e.altKey &&
          ((e.key.toLowerCase() === "z" && e.shiftKey) ||
            (!e.shiftKey && e.ctrlKey && e.key.toLowerCase() === "y")),
        preventDefault: true,
        handler: () => {
          if (canvas.canRedo) canvas.redo();
        },
      },
      {
        key: (e) =>
          (e.metaKey || e.ctrlKey) &&
          !e.altKey &&
          !e.shiftKey &&
          e.key.toLowerCase() === "z",
        preventDefault: true,
        handler: () => {
          if (canvas.canUndo) canvas.undo();
        },
      },
    ],
    { scope: "canvas", enabled: Boolean(activeEpisode) }
  );

  const canvasContextValue = useMemo(
    () => ({
      charactersById,
      shotsById,
      nodes: canvas.nodes,
      edges: canvas.edges,
      updateNodeData: canvas.updateNodeData,
      updateShotPrompt: (shotId: string, prompt: string) =>
        episodeActions.updateShot(shotId, { prompt }),
      updateShotSubtitle: (shotId: string, subtitle: string) =>
        episodeActions.updateShot(shotId, { subtitle }),
      updateShotReview: (
        shotId: string,
        patch: {
          reviewStatus?: ShotReviewStatus;
          reviewNote?: string;
          touchReview?: boolean;
        }
      ) => episodeActions.updateShot(shotId, patch),
      generationsByShotId,
      enqueueShots: (shotIds: string[]) => void onEnqueue({ shotIds }),
      highlightedNodeId,
      selectedNodeId,
      reviewFilter: canvasReviewFilter,
      videoDefaults,
      characterRefsContext,
    }),
    [
      charactersById,
      shotsById,
      canvas.nodes,
      canvas.edges,
      canvas.updateNodeData,
      episodeActions,
      generationsByShotId,
      onEnqueue,
      highlightedNodeId,
      selectedNodeId,
      canvasReviewFilter,
      videoDefaults,
      characterRefsContext,
    ]
  );

  const activeEpisodeSummary = episodeId
    ? (activeProject.episodes.find((ep) => ep.id === episodeId) ?? null)
    : null;

  const selection: SelectionTarget = useMemo(
    () =>
      selectedNodeId
        ? { kind: "node", nodeId: selectedNodeId }
        : episodeId
          ? { kind: "episode", id: episodeId }
          : null,
    [selectedNodeId, episodeId]
  );

  // Refs for rare action callbacks so StoryCanvas stays memoized across selection
  // and inspector open/close transitions.
  const latestRef = useRef({
    activeProject,
    activeEpisode,
    activeSceneId,
    episodeId,
    selectedNodeId,
    highlightedNodeId,
    canvas,
    videoDefaults,
    shotsById,
  });
  latestRef.current = {
    activeProject,
    activeEpisode,
    activeSceneId,
    episodeId,
    selectedNodeId,
    highlightedNodeId,
    canvas,
    videoDefaults,
    shotsById,
  };

  const handleRetrySave = useCallback(() => {
    void latestRef.current.canvas.retrySave();
  }, []);

  const handleSelectNode = useCallback(
    (nodeId: string | null) => {
      setSelectedNodeId(nodeId);
      setHighlightedNodeId(null);
      setEpisodeInspectorOpen(false);
      if (nodeId) bringFloatingPanelToFront("inspector");
    },
    [setSelectedNodeId, setHighlightedNodeId]
  );

  const handleInspectEpisodeToggle = useCallback(() => {
    const hadSelectedNode = Boolean(latestRef.current.selectedNodeId);
    setSelectedNodeId(null);
    bringFloatingPanelToFront("inspector");
    setEpisodeInspectorOpen((prev) => (hadSelectedNode ? true : !prev));
  }, [setSelectedNodeId]);

  const handleOpenStoryboard = useCallback(() => {
    const {
      activeProject: proj,
      activeEpisode: ep,
      activeSceneId: scId,
      episodeId: epId,
    } = latestRef.current;
    const targetEpId = ep?.id ?? epId;
    if (!targetEpId) return;
    navigate(episodePath(proj.id, targetEpId, "storyboard", null, scId));
  }, [navigate]);

  const handleOpenPolish = useCallback(() => {
    const {
      activeProject: proj,
      activeEpisode: ep,
      activeSceneId: scId,
      episodeId: epId,
    } = latestRef.current;
    const targetEpId = ep?.id ?? epId;
    if (!targetEpId) return;
    navigate(episodePath(proj.id, targetEpId, "review", null, scId));
  }, [navigate]);

  const handleEnqueueEpisode = useCallback(
    (filter: EnqueueFilter) => {
      const ep = latestRef.current.activeEpisode;
      if (!ep) return;
      void onEnqueue({ episodeId: ep.id, filter });
    },
    [onEnqueue]
  );

  const handleArrangeCanvas = useCallback(() => {
    const { activeEpisode: ep, canvas: c, videoDefaults: vd } =
      latestRef.current;
    if (!ep) return;
    const arranged = arrangeCanvasNodes(c.nodes, c.edges, ep.shots, {
      width: vd.width,
      height: vd.height,
    });
    void c.replaceCanvas(arranged, c.edges);
    toast.add({
      type: "success",
      title: "已按分镜顺序整理画布",
    });
  }, []);

  const handleClearCanvas = useCallback(async () => {
    const c = latestRef.current.canvas;
    const shotCount = c.nodes.filter((n) => n.type === "shot").length;
    const ok = await confirm({
      title: "清空画布",
      description: `将移除画布上全部 ${c.nodes.length} 个节点和连线，并删除其中 ${shotCount} 个分镜及其生成记录。此操作不可撤销。`,
      confirmLabel: "确认清空",
    });
    if (!ok) return;
    setSelectedNodeId(null);
    await c.clearCanvas();
    toast.add({ type: "success", title: "画布已清空" });
  }, [confirm, setSelectedNodeId]);

  const handleDropCharacter = useCallback(
    (charId: string, pos: { x: number; y: number }) => {
      const id = latestRef.current.canvas.addCharacterNode(charId, pos);
      setSelectedNodeId(id);
    },
    [setSelectedNodeId]
  );

  const handleImportEpisodeBundle = useCallback(
    (file: File) => {
      void episodeActions.importEpisodeBundle(
        latestRef.current.activeProject.id,
        file
      );
    },
    [episodeActions]
  );

  const handleInspectorOpenStoryboard = useCallback(() => {
    const {
      activeProject: proj,
      activeSceneId: scId,
      episodeId: epId,
    } = latestRef.current;
    if (!epId) return;
    setEpisodeInspectorOpen(false);
    navigate(episodePath(proj.id, epId, "storyboard", null, scId));
  }, [navigate]);

  const handleInspectorInspectEpisode = useCallback(() => {
    setSelectedNodeId(null);
    bringFloatingPanelToFront("inspector");
    setEpisodeInspectorOpen(true);
  }, [setSelectedNodeId]);

  const handleEnqueueShot = useCallback(
    (shotId: string) => void onEnqueue({ shotIds: [shotId] }),
    [onEnqueue]
  );

  const handleOpenCharacter = useCallback(
    (charId: string) =>
      selectProjectCharacter(latestRef.current.activeProject.id, charId),
    [selectProjectCharacter]
  );

  const handleOpenProjectAssets = useCallback(
    () => navigate(`/projects/${latestRef.current.activeProject.id}/assets`),
    [navigate]
  );

  const handleHighlightNode = useCallback(
    (nodeId: string) => {
      setHighlightedNodeId(nodeId);
      bumpHighlight();
    },
    [setHighlightedNodeId, bumpHighlight]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      const {
        canvas: c,
        shotsById: shotsMap,
        selectedNodeId: selId,
        highlightedNodeId: hiId,
      } = latestRef.current;
      const target = c.nodes.find((n) => n.id === nodeId);
      const shot =
        target?.type === "shot" ? shotsMap.get(target.data.shotId) : null;
      const desc =
        target?.type === "shot"
          ? `确定要删除分镜「${shot?.name ?? target.data.shotId}」及其生成记录吗？此操作不可撤销。`
          : "确定要从画布移除该节点吗？";
      void confirm({
        title: target?.type === "shot" ? "删除分镜节点" : "移除画布节点",
        description: desc,
        confirmLabel: "确认删除",
      }).then((ok) => {
        if (!ok) return;
        c.deleteNodeById(nodeId);
        if (selId === nodeId) setSelectedNodeId(null);
        if (hiId === nodeId) setHighlightedNodeId(null);
      });
    },
    [confirm, setSelectedNodeId, setHighlightedNodeId]
  );

  const handleCloseInspector = useCallback(() => {
    setSelectedNodeId(null);
    setEpisodeInspectorOpen(false);
  }, [setSelectedNodeId]);

  return (
    <>
      <ReactFlowProvider key={activeEpisode?.id ?? episodeId ?? "loading"}>
        <CanvasProvider value={canvasContextValue}>
          <StoryCanvas
            episodeName={
              activeEpisode?.name ?? activeEpisodeSummary?.name ?? "加载中..."
            }
            projectName={activeProject.name}
            headerStats={headerStats}
            isLoading={!activeEpisode || isEpisodePending}
            nodes={canvas.nodes}
            edges={canvas.edges}
            shots={activeEpisode?.shots ?? EMPTY_SHOTS}
            generationsByShotId={generationsByShotId}
            reviewFilter={canvasReviewFilter}
            onReviewFilterChange={setCanvasReviewFilter}
            projectAssets={canvasProjectAssets}
            initialViewport={canvas.initialViewport}
            saveStatus={canvas.saveStatus}
            saveError={canvas.saveError}
            onRetrySave={handleRetrySave}
            onNodesChange={canvas.onNodesChange}
            onEdgesChange={canvas.onEdgesChange}
            onConnect={canvas.onConnect}
            onNodesDelete={canvas.onNodesDelete}
            onEdgesDelete={canvas.onEdgesDelete}
            onViewportChange={canvas.onViewportChange}
            onSelectNode={handleSelectNode}
            highlightedNodeId={highlightedNodeId}
            highlightNonce={highlightNonce}
            onInspectEpisode={handleInspectEpisodeToggle}
            onOpenStoryboard={handleOpenStoryboard}
            onOpenPolish={handleOpenPolish}
            hasStory={Boolean(activeEpisode?.storyboard?.story?.trim())}
            onOpenStory={onOpenStory}
            onOpenStitch={onOpenStitch}
            onEnqueueEpisode={handleEnqueueEpisode}
            canUndo={canvas.canUndo}
            canRedo={canvas.canRedo}
            onUndo={canvas.undo}
            onRedo={canvas.redo}
            onArrangeCanvas={handleArrangeCanvas}
            onClearCanvas={handleClearCanvas}
            onDropCharacter={handleDropCharacter}
            onFocusCharacters={expandSidebar}
            onImportEpisodeBundle={handleImportEpisodeBundle}
          />
        </CanvasProvider>
      </ReactFlowProvider>

      <InspectorPanel
        open={inspectorOpen}
        activeTab="projects"
        selection={selection}
        projects={projects}
        activeProject={activeProject}
        activeEpisode={activeEpisode}
        charactersById={charactersById}
        projectAssetsById={projectAssetsById}
        shotsById={shotsById}
        generationsByShotId={generationsByShotId}
        nodes={canvas.nodes}
        edges={canvas.edges}
        textModelConfigured={textModelConfigured}
        onUpdateProject={projectActions.updateProject}
        onUpdateEpisode={episodeActions.updateEpisode}
        onOpenStoryboard={handleInspectorOpenStoryboard}
        onInspectEpisode={handleInspectorInspectEpisode}
        onExportEpisode={episodeActions.exportEpisodeBundle}
        onEnqueueShot={handleEnqueueShot}
        onUpdateShot={episodeActions.updateShot}
        onOpenCharacter={handleOpenCharacter}
        onOpenProjectAssets={handleOpenProjectAssets}
        onUpdateNodeData={canvas.updateNodeData}
        onUpdateGeneration={episodeActions.updateGeneration}
        onAcceptShotVersion={episodeActions.acceptShotVersion}
        onDeleteGeneration={episodeActions.deleteGeneration}
        highlightedNodeId={highlightedNodeId}
        onHighlightNode={handleHighlightNode}
        onDeleteNode={handleDeleteNode}
        onClose={handleCloseInspector}
      />
    </>
  );
}
