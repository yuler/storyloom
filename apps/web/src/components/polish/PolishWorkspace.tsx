import { useCallback, useEffect, useMemo, useState } from "react";
import {
  formatBytesCompact,
  isGenerationDiscarded,
  resolveDefaults,
  type Character,
  type EnqueueFilter,
  type FrameAnchorRole,
  type GenerationView,
  type Project,
  type QueueSnapshot,
  type Scene,
  type ShotKeyframePrompt,
  type ShotReviewStatus,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import {
  ChevronRight,
  Clapperboard,
  Film,
  LayoutGrid,
  ListOrdered,
  Settings2,
  Trash2,
} from "lucide-react";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { BatchEnqueueButton } from "@/components/shared/BatchEnqueueButton";
import {
  countPolishAttention,
  EpisodeViewTabs,
} from "@/components/shared/EpisodeViewTabs";
import {
  EpisodeHeaderStats,
  type EpisodeHeaderStatsValue,
} from "@/components/shared/EpisodeHeaderStats";
import { EpisodeStoryButton } from "@/components/shared/EpisodeStoryDialog";
import { useRegisterCommandContext } from "@/hooks/useCommandPaletteStore";
import { useHotkeys } from "@/hooks/useHotkeys";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ShortcutKbd } from "@/components/ui/kbd";
import { toast } from "@/components/ui/toast";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import { useQueueSnapshot } from "@/hooks/useQueue";
import type { EpisodeDetail } from "@/lib/api";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { labelGenerations } from "@/lib/generations";
import { isEditableEventTarget } from "@/lib/mediaClipboard";
import type { StoryFlowNode } from "@/types/canvas";
import { PolishEditorPane } from "./PolishEditorPane";
import { PolishShotList } from "./PolishShotList";
import { PolishStage } from "./PolishStage";
import { useReviewProgress } from "./useReviewProgress";

interface PolishWorkspaceProps {
  project: Project;
  episode: EpisodeDetail;
  headerStats?: EpisodeHeaderStatsValue | null;
  nodes: StoryFlowNode[];
  edges: Edge[];
  sceneCanvases?: ReadonlyMap<
    string,
    { nodes: StoryFlowNode[]; edges: Edge[] }
  >;
  scenes?: Scene[];
  showSceneDividers?: boolean;
  charactersById: Map<string, Character>;
  characterRefsContext?: ResolveNodeImagesContext;
  generationsByShotId: Map<string, GenerationView[]>;
  queue?: QueueSnapshot;
  textModelConfigured: boolean;
  onOpenCanvas: (sceneId?: string | null) => void;
  onJumpToCanvasNode: (nodeId: string, sceneId?: string | null) => void;
  onOpenStoryboard: (sceneId?: string | null) => void;
  onInspectEpisode: (sceneId?: string | null) => void;
  onOpenStory: () => void;
  onOpenStitch: () => void;
  onUpdateShot: (
    shotId: string,
    patch: {
      prompt?: string;
      subtitle?: string;
      imagePrompt?: string;
      keyframePrompts?: ShotKeyframePrompt[];
      seed?: number;
      seedLocked?: boolean;
      length?: number | null;
      reviewStatus?: ShotReviewStatus;
      reviewNote?: string;
      touchReview?: boolean;
    }
  ) => void;
  onAcceptShotVersion: (
    shotId: string,
    generationId: string
  ) => Promise<{ discardedCount: number }>;
  onUpdateGeneration: (
    generationId: string,
    patch: { note?: string; discarded?: boolean }
  ) => Promise<void>;
  onPurgeDiscarded: () => Promise<{ deletedCount: number; freedBytes: number }>;
  onSelectActiveVersion: (shotId: string, generationId: string) => void;
  onEnqueueEpisode: (filter: EnqueueFilter) => void;
  onEnqueueShot: (shotId: string) => void;
  onUpdateImageNodeData: (
    nodeId: string,
    patch: Record<string, unknown>,
    sceneId?: string | null
  ) => void;
  onRemoveKeyframeSlot: (args: {
    shotId: string;
    shotNodeId: string;
    nodeId: string;
    edgeId?: string;
    frameRole: FrameAnchorRole;
    framePosition?: number;
  }) => Promise<void> | void;
}

export function PolishWorkspace({
  project,
  episode,
  headerStats = null,
  nodes,
  edges,
  sceneCanvases,
  scenes,
  showSceneDividers = false,
  charactersById,
  characterRefsContext,
  generationsByShotId,
  queue: queueProp,
  textModelConfigured,
  onOpenCanvas,
  onJumpToCanvasNode,
  onOpenStoryboard,
  onInspectEpisode,
  onOpenStory,
  onOpenStitch,
  onUpdateShot,
  onAcceptShotVersion,
  onUpdateGeneration,
  onPurgeDiscarded,
  onSelectActiveVersion,
  onEnqueueEpisode,
  onEnqueueShot,
  onUpdateImageNodeData,
  onRemoveKeyframeSlot,
}: PolishWorkspaceProps) {
  const liveQueue = useQueueSnapshot(queueProp === undefined);
  const queue = queueProp !== undefined ? queueProp : liveQueue;
  const [autoAdvance, setAutoAdvance] = usePersistedBool(
    "storyloom:polishAutoAdvance",
    true
  );
  const [editorOpen, setEditorOpen] = usePersistedBool(
    "storyloom:reviewEditorOpen",
    true
  );
  const [purging, setPurging] = useState(false);
  const { confirm, confirmDialog } = useConfirm();

  const {
    filter,
    setFilter,
    orderedShots,
    navList,
    selectedShot,
    selectedFullIdx,
    hasPrev,
    hasNext,
    goPrevShot,
    goNextShot,
    setSelectedShotId,
    activeVersionByShotId,
    posterByShotId,
    shotNodeIdByShotId,
    hasPendingToReview,
    jumpToNextPending,
  } = useReviewProgress({
    episode,
    nodes,
    edges,
    sceneCanvases,
    generationsByShotId,
  });

  const selectedSceneCanvas = useMemo(() => {
    if (selectedShot?.sceneId && sceneCanvases?.has(selectedShot.sceneId)) {
      return sceneCanvases.get(selectedShot.sceneId)!;
    }
    return { nodes, edges };
  }, [selectedShot?.sceneId, sceneCanvases, nodes, edges]);

  const selectedGens = useMemo(
    () => (selectedShot ? (generationsByShotId.get(selectedShot.id) ?? []) : []),
    [selectedShot, generationsByShotId]
  );

  const selectedActiveVersion = useMemo(() => {
    if (!selectedShot) return undefined;
    const versions = labelGenerations(selectedGens);
    const activeId = activeVersionByShotId.get(selectedShot.id);
    const picked = versions.find((v) => v.id === activeId);
    if (picked) return picked;
    const nonDiscarded = versions.filter((v) => !isGenerationDiscarded(v));
    return (
      [...nonDiscarded].reverse().find((v) => v.status === "done") ??
      nonDiscarded.at(-1) ??
      versions.at(-1)
    );
  }, [selectedShot, selectedGens, activeVersionByShotId]);

  const discardedStats = useMemo(() => {
    let count = 0;
    let bytes = 0;
    for (const list of generationsByShotId.values()) {
      for (const g of list) {
        if (isGenerationDiscarded(g)) {
          count += 1;
          bytes += g.assetSize ?? 0;
        }
      }
    }
    return { count, bytes };
  }, [generationsByShotId]);

  const polishAttentionCount = useMemo(
    () => countPolishAttention(orderedShots, generationsByShotId),
    [orderedShots, generationsByShotId]
  );

  const handleSetReviewStatus = useCallback(
    (status: ShotReviewStatus) => {
      if (!selectedShot) return;
      onUpdateShot(selectedShot.id, { reviewStatus: status, touchReview: true });
      if (autoAdvance && status !== "unreviewed") {
        goNextShot();
      }
    },
    [selectedShot, onUpdateShot, autoAdvance, goNextShot]
  );

  useRegisterCommandContext("review", () => ({
    selectedShot: selectedShot
      ? {
          id: selectedShot.id,
          name: selectedShot.name,
          reviewStatus: selectedShot.reviewStatus ?? "unreviewed",
        }
      : null,
    setReviewStatus: handleSetReviewStatus,
    enqueueCurrentShot: () => {
      if (selectedShot) onEnqueueShot(selectedShot.id);
    },
  }));

  // Keyboard shortcuts: ←/→ or ↑/↓ or j/k navigate timeline, 1=OK, 2=待重跑, 3=待定
  useHotkeys(
    [
      {
        key: (e) =>
          e.key === "ArrowRight" ||
          e.key === "ArrowDown" ||
          e.key === "j" ||
          e.key === "J",
        noModifiers: true,
        preventDefault: true,
        handler: () => goNextShot(),
      },
      {
        key: (e) =>
          e.key === "ArrowLeft" ||
          e.key === "ArrowUp" ||
          e.key === "k" ||
          e.key === "K",
        noModifiers: true,
        preventDefault: true,
        handler: () => goPrevShot(),
      },
      {
        key: "1",
        noModifiers: true,
        preventDefault: true,
        handler: () => handleSetReviewStatus("ok"),
      },
      {
        key: "2",
        noModifiers: true,
        preventDefault: true,
        handler: () => handleSetReviewStatus("needs_rerun"),
      },
      {
        key: "3",
        noModifiers: true,
        preventDefault: true,
        handler: () => handleSetReviewStatus("pending"),
      },
      {
        key: "0",
        noModifiers: true,
        preventDefault: true,
        handler: () => handleSetReviewStatus("unreviewed"),
      },
      {
        key: "r",
        noModifiers: true,
        shift: false,
        enabled: Boolean(selectedShot),
        preventDefault: true,
        handler: () => {
          if (selectedShot) onEnqueueShot(selectedShot.id);
        },
      },
      {
        key: "e",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => onOpenStitch(),
      },
    ],
    { scope: "review", enabled: navList.length > 0 }
  );

  const resolvedDefaults = resolveDefaults(project, episode);
  const targetAspect = {
    width: resolvedDefaults.width,
    height: resolvedDefaults.height,
  };

  const handlePurgeDiscarded = async () => {
    if (discardedStats.count === 0 || purging) return;
    const sizeText =
      discardedStats.bytes > 0
        ? `，预计释放约 ${formatBytesCompact(discardedStats.bytes)}`
        : "";
    const ok = await confirm({
      title: "清理已作废版本",
      description: `将永久删除本集 ${discardedStats.count} 个已作废的视频版本及其视频文件${sizeText}。此操作不可撤销。`,
      confirmLabel: "确认清理",
    });
    if (!ok) return;
    setPurging(true);
    try {
      const res = await onPurgeDiscarded();
      toast.add({
        type: "success",
        title: `已清理 ${res.deletedCount} 个作废版本`,
        description:
          res.freedBytes > 0
            ? `释放空间 ${formatBytesCompact(res.freedBytes)}`
            : undefined,
      });
    } finally {
      setPurging(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 @container flex-col bg-background">
      <header className="@container flex h-14 shrink-0 items-center gap-3 border-b bg-card px-4 text-[13px]">
        <SidebarExpandButton />
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={() => onInspectEpisode(selectedShot?.sceneId)}
            title={`${project.name} / ${episode.name} · 分集设置`}
            className="flex min-w-0 shrink items-center gap-2 hover:text-primary"
          >
            <span className="hidden max-w-[260px] truncate text-muted-foreground @[560px]:block">
              {project.name}
            </span>
            <ChevronRight className="hidden size-3.5 shrink-0 text-muted-foreground @[560px]:block" />
            <span className="truncate font-semibold">{episode.name}</span>
            <Settings2 className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
          <EpisodeHeaderStats stats={headerStats} />
        </div>

        {discardedStats.count > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={purging}
            onClick={() => void handlePurgeDiscarded()}
            title={`清理 ${discardedStats.count} 个已作废版本`}
            className="shrink-0 gap-1 text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
            <span className="hidden @[720px]:inline">
              清理作废 ({discardedStats.count})
            </span>
          </Button>
        )}

        <div className="flex shrink-0 items-center gap-2">
          <EpisodeViewTabs
            active="review"
            attentionCount={polishAttentionCount}
            onSelectCanvas={() => onOpenCanvas(selectedShot?.sceneId)}
            onSelectStoryboard={() => onOpenStoryboard(selectedShot?.sceneId)}
          />

          <EpisodeStoryButton
            hasStory={Boolean(episode.storyboard?.story?.trim())}
            onClick={onOpenStory}
          />

          <Button
            variant="outline"
            size="sm"
            title="合成成片 (E)"
            onClick={onOpenStitch}
          >
            <Film className="text-emerald-600" />
            <span className="hidden @[480px]:inline">合成成片</span>
            <ShortcutKbd keys="E" className="hidden @[640px]:inline-flex" />
          </Button>

          <BatchEnqueueButton
            shots={orderedShots}
            generationsByShotId={generationsByShotId}
            hotkey="B"
            onEnqueue={onEnqueueEpisode}
          />
        </div>
      </header>

      {orderedShots.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
          <p className="text-sm font-medium text-foreground">本集还没有分镜</p>
          <p className="text-xs">
            请先在「分镜」或「画布」视图创建分镜并生成视频。
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {selectedShot && (
              <>
                <PolishStage
                  shot={selectedShot}
                  shotNodeId={shotNodeIdByShotId.get(selectedShot.id)}
                  nodes={selectedSceneCanvas.nodes}
                  edges={selectedSceneCanvas.edges}
                  charactersById={charactersById}
                  characterRefsContext={characterRefsContext}
                  shotPositionLabel={`#${String(selectedFullIdx + 1).padStart(2, "0")} / ${orderedShots.length}`}
                  hasPrev={hasPrev}
                  hasNext={hasNext}
                  posterUrl={posterByShotId.get(selectedShot.id)}
                  generations={selectedGens}
                  activeVersionId={activeVersionByShotId.get(selectedShot.id)}
                  targetAspect={targetAspect}
                  queue={queue}
                  autoAdvance={autoAdvance}
                  editorOpen={editorOpen}
                  onAutoAdvanceChange={setAutoAdvance}
                  onToggleEditor={() => setEditorOpen(!editorOpen)}
                  onJumpToCanvasNode={(nodeId) =>
                    onJumpToCanvasNode(nodeId, selectedShot.sceneId)
                  }
                  onPrevShot={goPrevShot}
                  onNextShot={goNextShot}
                  onSelectActiveVersion={(genId) =>
                    onSelectActiveVersion(selectedShot.id, genId)
                  }
                  onSetReviewStatus={handleSetReviewStatus}
                  onAcceptAndDiscardOthers={async (genId) => {
                    const res = await onAcceptShotVersion(selectedShot.id, genId);
                    toast.add({
                      type: "success",
                      title: "已采纳并标为 OK",
                      description:
                        res.discardedCount > 0
                          ? `同时软作废了 ${res.discardedCount} 个旧版本`
                          : undefined,
                    });
                    if (autoAdvance) goNextShot();
                  }}
                  onToggleDiscardVersion={async (genId, discarded) => {
                    await onUpdateGeneration(genId, { discarded });
                    toast.add({
                      type: "info",
                      title: discarded ? "已软作废该版本" : "已恢复该版本",
                    });
                  }}
                  onUpdateImageNodeData={(nodeId, patch) =>
                    onUpdateImageNodeData(nodeId, patch, selectedShot.sceneId)
                  }
                  onRemoveKeyframeSlot={onRemoveKeyframeSlot}
                />

                {editorOpen && (
                  <PolishEditorPane
                    shot={selectedShot}
                    shotNodeId={shotNodeIdByShotId.get(selectedShot.id)}
                    generations={selectedGens}
                    currentVersion={selectedActiveVersion}
                    inheritedLength={resolvedDefaults.length}
                    fps={resolvedDefaults.fps}
                    textModelConfigured={textModelConfigured}
                    onJumpToCanvasNode={(nodeId) =>
                      onJumpToCanvasNode(nodeId, selectedShot.sceneId)
                    }
                    onUpdateShot={onUpdateShot}
                    onUpdateGenerationNote={(genId, note) =>
                      onUpdateGeneration(genId, { note })
                    }
                    onEnqueueShot={onEnqueueShot}
                  />
                )}
              </>
            )}
          </div>

          <PolishShotList
            shots={orderedShots}
            scenes={scenes}
            showSceneDividers={showSceneDividers}
            selectedShotId={selectedShot?.id ?? null}
            filter={filter}
            fps={resolvedDefaults.fps}
            defaultLength={resolvedDefaults.length}
            generationsByShotId={generationsByShotId}
            posterByShotId={posterByShotId}
            onFilterChange={setFilter}
            onSelectShot={setSelectedShotId}
            onJumpNextPending={jumpToNextPending}
            hasPendingToReview={hasPendingToReview}
          />
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
