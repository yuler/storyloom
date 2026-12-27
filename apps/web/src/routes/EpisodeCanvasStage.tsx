import { useMemo, useState } from "react";
import type {
  Character,
  EnqueueFilter,
  GenerationView,
  ProjectAsset,
  QueueSnapshot,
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
import { VIRTUAL_ASSET_PREFIX } from "@/components/canvas/nodes/ProjectAssetNode";
import { InspectorPanel } from "@/components/inspector/InspectorPanel";
import type { ConfirmOptions } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import type { useEpisodeActions } from "@/hooks/useEpisodeActions";
import type { useEpisodeCanvas } from "@/hooks/useEpisodeCanvas";
import { useHotkeys } from "@/hooks/useHotkeys";
import type { useProjectActions } from "@/hooks/useProjectActions";
import { api, type EpisodeDetail, type ProjectWithEpisodes } from "@/lib/api";
import { arrangeCanvasNodes } from "@/lib/arrangeCanvas";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { episodePath } from "@/routes/routes";
import type { SelectionTarget } from "@/types/canvas";

interface EpisodeCanvasStageProps {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes;
  activeEpisode: EpisodeDetail | null;
  episodeId?: string;
  isEpisodePending: boolean;
  charactersById: Map<string, Character>;
  shotsById: Map<string, Shot>;
  generationsByShotId: Map<string, GenerationView[]>;
  characterRefsContext: ResolveNodeImagesContext;
  videoDefaults: { width: number; height: number; fps: number; length: number };
  queue?: QueueSnapshot;
  textModelConfigured: boolean;
  canvas: ReturnType<typeof useEpisodeCanvas>;
  selectedNodeId: string | null;
  setSelectedNodeId: (nodeId: string | null) => void;
  highlightedNodeId: string | null;
  setHighlightedNodeId: (nodeId: string | null) => void;
  highlightNonce: number;
  bumpHighlight: () => void;
  topFloatingPanel: "inspector" | "queue";
  setTopFloatingPanel: (panel: "inspector" | "queue") => void;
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
  onOpenStitch: () => void;
}

export function EpisodeCanvasStage({
  projects,
  activeProject,
  activeEpisode,
  episodeId,
  isEpisodePending,
  charactersById,
  shotsById,
  generationsByShotId,
  characterRefsContext,
  videoDefaults,
  queue,
  textModelConfigured,
  canvas,
  selectedNodeId,
  setSelectedNodeId,
  highlightedNodeId,
  setHighlightedNodeId,
  highlightNonce,
  bumpHighlight,
  topFloatingPanel,
  setTopFloatingPanel,
  expandSidebar,
  confirm,
  projectActions,
  episodeActions,
  selectProjectCharacter,
  onEnqueue,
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
      queue,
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
      queue,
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

  const selection: SelectionTarget = selectedNodeId
    ? { kind: "node", nodeId: selectedNodeId }
    : episodeId
      ? { kind: "episode", id: episodeId }
      : null;

  return (
    <>
      <ReactFlowProvider key={activeEpisode?.id ?? episodeId ?? "loading"}>
        <CanvasProvider value={canvasContextValue}>
          <StoryCanvas
            episodeName={
              activeEpisode?.name ?? activeEpisodeSummary?.name ?? "加载中..."
            }
            projectName={activeProject.name}
            isLoading={!activeEpisode || isEpisodePending}
            nodes={canvas.nodes}
            edges={canvas.edges}
            shots={activeEpisode?.shots ?? []}
            generationsByShotId={generationsByShotId}
            reviewFilter={canvasReviewFilter}
            onReviewFilterChange={setCanvasReviewFilter}
            projectAssets={canvasProjectAssets}
            initialViewport={canvas.initialViewport}
            saveStatus={canvas.saveStatus}
            saveError={canvas.saveError}
            onRetrySave={() => {
              void canvas.retrySave();
            }}
            onNodesChange={canvas.onNodesChange}
            onEdgesChange={canvas.onEdgesChange}
            onConnect={canvas.onConnect}
            onNodesDelete={canvas.onNodesDelete}
            onEdgesDelete={canvas.onEdgesDelete}
            onViewportChange={canvas.onViewportChange}
            onSelectNode={(nodeId) => {
              setSelectedNodeId(nodeId);
              setHighlightedNodeId(null);
              setEpisodeInspectorOpen(false);
              if (nodeId) setTopFloatingPanel("inspector");
            }}
            highlightedNodeId={highlightedNodeId}
            highlightNonce={highlightNonce}
            onInspectEpisode={() => {
              setSelectedNodeId(null);
              setTopFloatingPanel("inspector");
              setEpisodeInspectorOpen((prev) =>
                selectedNodeId ? true : !prev
              );
            }}
            onOpenStoryboard={() => {
              const targetEpId = activeEpisode?.id ?? episodeId;
              if (!targetEpId) return;
              navigate(episodePath(activeProject.id, targetEpId, "storyboard"));
            }}
            onOpenPolish={() => {
              const targetEpId = activeEpisode?.id ?? episodeId;
              if (!targetEpId) return;
              navigate(episodePath(activeProject.id, targetEpId, "review"));
            }}
            onOpenStitch={onOpenStitch}
            onEnqueueEpisode={(filter) => {
              if (!activeEpisode) return;
              void onEnqueue({ episodeId: activeEpisode.id, filter });
            }}
            canUndo={canvas.canUndo}
            canRedo={canvas.canRedo}
            onUndo={canvas.undo}
            onRedo={canvas.redo}
            onArrangeCanvas={() => {
              if (!activeEpisode) return;
              const arranged = arrangeCanvasNodes(
                canvas.nodes,
                canvas.edges,
                activeEpisode.shots,
                {
                  width: videoDefaults.width,
                  height: videoDefaults.height,
                }
              );
              void canvas.replaceCanvas(arranged, canvas.edges);
              toast.add({
                type: "success",
                title: "已按分镜顺序整理画布",
              });
            }}
            onClearCanvas={async () => {
              const shotCount = canvas.nodes.filter(
                (n) => n.type === "shot"
              ).length;
              const ok = await confirm({
                title: "清空画布",
                description: `将移除画布上全部 ${canvas.nodes.length} 个节点和连线，并删除其中 ${shotCount} 个分镜及其生成记录。此操作不可撤销。`,
                confirmLabel: "确认清空",
              });
              if (!ok) return;
              setSelectedNodeId(null);
              await canvas.clearCanvas();
              toast.add({ type: "success", title: "画布已清空" });
            }}
            onDropCharacter={(charId, pos) => {
              const id = canvas.addCharacterNode(charId, pos);
              setSelectedNodeId(id);
            }}
            onFocusCharacters={expandSidebar}
            onImportEpisodeBundle={(file) =>
              void episodeActions.importEpisodeBundle(activeProject.id, file)
            }
          />
        </CanvasProvider>
      </ReactFlowProvider>

      <InspectorPanel
        open={inspectorOpen}
        zIndex={topFloatingPanel === "inspector" ? 42 : 40}
        onBringToFront={() => setTopFloatingPanel("inspector")}
        activeTab="projects"
        selection={selection}
        projects={projects}
        activeProject={activeProject}
        activeEpisode={activeEpisode}
        charactersById={charactersById}
        projectAssetsById={projectAssetsById}
        shotsById={shotsById}
        generationsByShotId={generationsByShotId}
        queue={queue}
        nodes={canvas.nodes}
        edges={canvas.edges}
        textModelConfigured={textModelConfigured}
        onUpdateProject={projectActions.updateProject}
        onUpdateEpisode={episodeActions.updateEpisode}
        onOpenStoryboard={() => {
          if (!episodeId) return;
          setEpisodeInspectorOpen(false);
          navigate(episodePath(activeProject.id, episodeId, "storyboard"));
        }}
        onInspectEpisode={() => {
          setSelectedNodeId(null);
          setTopFloatingPanel("inspector");
          setEpisodeInspectorOpen(true);
        }}
        onExportEpisode={episodeActions.exportEpisodeBundle}
        onEnqueueShot={(shotId) => void onEnqueue({ shotIds: [shotId] })}
        onUpdateShot={episodeActions.updateShot}
        onOpenCharacter={(charId) =>
          selectProjectCharacter(activeProject.id, charId)
        }
        onOpenProjectAssets={() =>
          navigate(`/projects/${activeProject.id}/assets`)
        }
        onUpdateNodeData={canvas.updateNodeData}
        onUpdateGeneration={episodeActions.updateGeneration}
        onAcceptShotVersion={episodeActions.acceptShotVersion}
        onDeleteGeneration={episodeActions.deleteGeneration}
        highlightedNodeId={highlightedNodeId}
        onHighlightNode={(nodeId) => {
          setHighlightedNodeId(nodeId);
          bumpHighlight();
        }}
        onDeleteNode={(nodeId) => {
          const target = canvas.nodes.find((n) => n.id === nodeId);
          const shot =
            target?.type === "shot" ? shotsById.get(target.data.shotId) : null;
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
            canvas.deleteNodeById(nodeId);
            if (selectedNodeId === nodeId) setSelectedNodeId(null);
            if (highlightedNodeId === nodeId) setHighlightedNodeId(null);
          });
        }}
        onClose={() => {
          setSelectedNodeId(null);
          setEpisodeInspectorOpen(false);
        }}
      />
    </>
  );
}
