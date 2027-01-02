import { memo, useCallback } from "react";
import {
  DEFAULT_VIDEO_PARAMS,
  formatFrameAnchorLabel,
  readImageEdgeAnchor,
  resolveDefaults,
  type Character,
  type Episode,
  type GenerationView,
  type Project,
  type ProjectAsset,
  type ProjectCastMember,
  type QueueSnapshot,
  type Shot,
  type ShotKeyframePrompt,
  type ShotMode,
  type ShotReviewStatus,
  type VideoDefaults,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { GripHorizontal, Play, SlidersHorizontal, X } from "lucide-react";
import { inferShotMode } from "@/components/canvas/canvasRules";
import { VIRTUAL_ASSET_PREFIX } from "@/components/canvas/nodes/ProjectAssetNode";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useFloatingPanel } from "@/hooks/useFloatingPanel";
import { useQueueSnapshot } from "@/hooks/useQueue";
import {
  bringFloatingPanelToFront,
  useFloatingPanelZ,
} from "@/hooks/useWorkspacePanels";
import { resolveImageNodeAutoHandoff } from "@/lib/autoHandoff";
import { countShotRefImages } from "@/lib/characterRefs";
import { FLOATING_RESIZE_HANDLES } from "@/lib/floatingRect";
import { cn } from "@/lib/utils";
import type {
  ImageFlowNode,
  SelectionTarget,
  StoryFlowNode,
} from "@/types/canvas";

const INSPECTOR_RECT_KEY = "storyloom:inspectorPanelRect";
import { CharacterInspector } from "./CharacterInspector";
import { ProjectAssetInspector } from "./ProjectAssetInspector";
import {
  EpisodeInspector,
  ProjectInspector,
} from "./ProjectEpisodeInspector";
import { ImageInspector, type ImagePreviewItem } from "./ImageInspector";
import { ShotInspector } from "./ShotInspector";
import { VideoInspector } from "./VideoInspector";

interface InspectorPanelProps {
  open: boolean;
  zIndex?: number;
  onBringToFront?: () => void;
  activeTab: "projects" | "characters";
  selection: SelectionTarget;
  projects: Project[];
  activeProject: Project | null;
  activeEpisode: Episode | null;
  charactersById: Map<string, Character>;
  projectAssetsById?: Map<string, ProjectAsset>;
  shotsById: Map<string, Shot>;
  generationsByShotId: Map<string, GenerationView[]>;
  queue?: QueueSnapshot;
  nodes: StoryFlowNode[];
  edges: Edge[];
  textModelConfigured: boolean;
  onUpdateProject: (
    id: string,
    patch: {
      name?: string;
      description?: string;
      stylePrefix?: string;
      styleSuffix?: string;
      defaults?: VideoDefaults;
      cast?: ProjectCastMember[];
    }
  ) => void;
  onUpdateEpisode: (
    id: string,
    patch: { name?: string; defaults?: VideoDefaults }
  ) => void;
  onOpenStoryboard?: () => void;
  onInspectEpisode?: () => void;
  onExportEpisode?: (episodeId: string, episodeName: string) => void;
  onEnqueueShot?: (shotId: string) => void;
  onUpdateShot: (
    id: string,
    patch: {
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
  ) => void;
  onOpenCharacter: (characterId: string) => void;
  onOpenProjectAssets?: () => void;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onUpdateGeneration?: (
    generationId: string,
    patch: { note?: string; discarded?: boolean }
  ) => Promise<void>;
  onAcceptShotVersion?: (
    shotId: string,
    generationId: string
  ) => Promise<unknown>;
  onDeleteGeneration?: (generationId: string) => Promise<void>;
  onDeleteNode: (nodeId: string) => void;
  highlightedNodeId: string | null;
  onHighlightNode: (nodeId: string) => void;
  onClose?: () => void;
}

export const InspectorPanel = memo(function InspectorPanel({
  open,
  zIndex: zIndexProp,
  onBringToFront: onBringToFrontProp,
  activeTab,
  selection,
  projects,
  activeProject,
  activeEpisode,
  charactersById,
  projectAssetsById,
  shotsById,
  generationsByShotId,
  queue: queueProp,
  nodes,
  edges,
  textModelConfigured,
  onUpdateProject,
  onUpdateEpisode,
  onOpenStoryboard,
  onInspectEpisode,
  onExportEpisode,
  onEnqueueShot,
  onUpdateShot,
  onOpenCharacter,
  onOpenProjectAssets,
  onUpdateNodeData,
  onUpdateGeneration,
  onAcceptShotVersion,
  onDeleteGeneration,
  onDeleteNode,
  highlightedNodeId,
  onHighlightNode,
  onClose,
}: InspectorPanelProps) {
  const liveQueue = useQueueSnapshot(open && queueProp === undefined);
  const queue = queueProp !== undefined ? queueProp : liveQueue;
  const liveZIndex = useFloatingPanelZ("inspector");
  const zIndex = zIndexProp ?? liveZIndex;
  const defaultBringToFront = useCallback(
    () => bringFloatingPanelToFront("inspector"),
    []
  );
  const onBringToFront = onBringToFrontProp ?? defaultBringToFront;
  const { rect, interacting, onDragPointerDown, getResizePointerDown, reset } =
    useFloatingPanel({
      storageKey: INSPECTOR_RECT_KEY,
      defaultWidth: 420,
      topOffset: 72,
      bottomOffset: 68,
      minWidth: 340,
      minHeight: 280,
      margin: 12,
    });
  const renderContent = () => {
    if (!selection) {
      if (activeTab === "characters") {
        return (
          <div className="py-12 text-center text-xs text-muted-foreground">
            在左侧或中间选择一个角色，即可在此编辑角色设定、生成 Prompt 与上传图片。
          </div>
        );
      }
      if (activeProject && activeEpisode) {
        return (
          <EpisodeInspector
            project={activeProject}
            episode={activeEpisode}
            onUpdateEpisode={onUpdateEpisode}
            onOpenStoryboard={onOpenStoryboard}
            onExportEpisode={onExportEpisode}
          />
        );
      }
      return (
        <div className="py-12 text-center text-xs text-muted-foreground">
          在左侧选择项目、分集或角色，或点击画布上的节点查看属性。
        </div>
      );
    }

    if (selection.kind === "project") {
      const proj = projects.find((p) => p.id === selection.id);
      if (!proj) return null;
      return (
        <ProjectInspector
          project={proj}
          characters={Array.from(charactersById.values())}
          onUpdateProject={onUpdateProject}
        />
      );
    }

    if (selection.kind === "episode") {
      if (!activeProject || !activeEpisode) return null;
      return (
        <EpisodeInspector
          project={activeProject}
          episode={activeEpisode}
          onUpdateEpisode={onUpdateEpisode}
          onOpenStoryboard={onOpenStoryboard}
          onExportEpisode={onExportEpisode}
        />
      );
    }

    if (selection.kind === "character") {
      const char = charactersById.get(selection.id);
      if (!char) return null;
      return (
        <CharacterInspector
          character={char}
          onOpenCharacter={onOpenCharacter}
        />
      );
    }

    if (selection.kind === "node") {
      if (selection.nodeId.startsWith(VIRTUAL_ASSET_PREFIX)) {
        const assetId = selection.nodeId.slice(VIRTUAL_ASSET_PREFIX.length);
        const asset = projectAssetsById?.get(assetId);
        if (!asset) return null;
        return (
          <ProjectAssetInspector
            asset={asset}
            activeImageId={
              activeEpisode?.storyboard?.projectAssetImageMap?.[asset.id]
            }
            onOpenProjectAssets={onOpenProjectAssets}
          />
        );
      }

      const node = nodes.find((n) => n.id === selection.nodeId);
      if (!node) return null;

      if (node.type === "shot" && activeProject && activeEpisode) {
        const shot = shotsById.get(node.data.shotId);
        if (!shot) return null;
        const inferred = inferShotMode(node.id, nodes, edges);
        const characterRefsContext = {
          projectCast: activeProject.cast,
          episodeStoryboard: activeEpisode.storyboard,
        };
        const sortedEpisodeShots = Array.from(shotsById.values()).sort(
          (a, b) =>
            (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
            a.createdAt.localeCompare(b.createdAt)
        );
        const curIdx = sortedEpisodeShots.findIndex((s) => s.id === shot.id);
        const prevShot = curIdx > 0 ? sortedEpisodeShots[curIdx - 1] : null;
        const prevShotNode = prevShot
          ? nodes.find(
              (n) => n.type === "shot" && n.data.shotId === prevShot.id
            )
          : undefined;
        const prevShotLastImageNode = prevShotNode
          ? (() => {
              const lastEdge = edges.find((e) => {
                if (e.target !== prevShotNode.id) return false;
                const src = nodes.find((n) => n.id === e.source);
                if (src?.type !== "image") return false;
                return (
                  readImageEdgeAnchor(
                    e.data as Record<string, unknown> | undefined
                  ).role === "last"
                );
              });
              const src = lastEdge
                ? nodes.find((n) => n.id === lastEdge.source)
                : undefined;
              return src?.type === "image" ? src : undefined;
            })()
          : undefined;
        return (
          <ShotInspector
            project={activeProject}
            episode={activeEpisode}
            shot={shot}
            shotNodeId={node.id}
            inferredMode={inferred}
            refImageCount={countShotRefImages(
              node.id,
              nodes,
              edges,
              charactersById,
              characterRefsContext
            )}
            generations={generationsByShotId.get(shot.id)}
            nodes={nodes}
            edges={edges}
            charactersById={charactersById}
            highlightedNodeId={highlightedNodeId}
            textModelConfigured={textModelConfigured}
            prevShotLastImageNode={prevShotLastImageNode}
            onHighlightNode={onHighlightNode}
            onInspectEpisode={onInspectEpisode}
            onUpdateNodeData={onUpdateNodeData}
            onUpdateShot={onUpdateShot}
            onDeleteNode={() => onDeleteNode(node.id)}
          />
        );
      }

      if (node.type === "character") {
        const char = charactersById.get(node.data.characterId);
        if (!char) {
          return (
            <div className="space-y-3 text-xs text-muted-foreground">
              <p>该节点引用的角色已被删除。</p>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => onDeleteNode(node.id)}
              >
                移除节点
              </Button>
            </div>
          );
        }
        return (
          <CharacterInspector
            character={char}
            nodeImageIds={node.data.imageIds}
            nodeImageId={node.data.imageId}
            characterRefsContext={{
              projectCast: activeProject?.cast,
              episodeStoryboard: activeEpisode?.storyboard,
            }}
            onSelectNodeImages={(imageIds) =>
              onUpdateNodeData(node.id, { imageIds, imageId: undefined })
            }
            onRemoveNode={() => onDeleteNode(node.id)}
            onOpenCharacter={onOpenCharacter}
          />
        );
      }

      const resolvedDefaults = activeProject
        ? resolveDefaults(activeProject, activeEpisode)
        : DEFAULT_VIDEO_PARAMS;
      const targetAspect = {
        width: resolvedDefaults.width,
        height: resolvedDefaults.height,
      };

      if (node.type === "image") {
        const mirrorSourceNode = node.data.mirrorOfNodeId
          ? nodes.find(
              (n) => n.type === "image" && n.id === node.data.mirrorOfNodeId
            )
          : undefined;
        const mirrorSourceLabel =
          mirrorSourceNode?.type === "image"
            ? mirrorSourceNode.data.label
            : undefined;
        const effectiveImageNode =
          mirrorSourceNode?.type === "image" &&
          !node.data.assetUrl &&
          mirrorSourceNode.data.assetUrl
            ? {
                ...node,
                data: {
                  ...node.data,
                  assetId: mirrorSourceNode.data.assetId,
                  assetUrl: mirrorSourceNode.data.assetUrl,
                  filename: mirrorSourceNode.data.filename,
                },
              }
            : node;

        const imageNodesById = new Map(
          nodes
            .filter((n) => n.type === "image")
            .map((n) => [n.id, n] as const)
        );
        const resolveImageAssetUrl = (imgNode: ImageFlowNode): string | undefined => {
          if (imgNode.data.assetUrl) return imgNode.data.assetUrl;
          if (!imgNode.data.mirrorOfNodeId) return undefined;
          return imageNodesById.get(imgNode.data.mirrorOfNodeId)?.data.assetUrl;
        };
        const shotNodeByShotId = new Map(
          nodes
            .filter((n) => n.type === "shot")
            .map((n) => [n.data.shotId, n] as const)
        );
        const sortedEpisodeShots = Array.from(shotsById.values()).sort(
          (a, b) =>
            (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
            a.createdAt.localeCompare(b.createdAt)
        );
        const previewGallery: ImagePreviewItem[] = [];
        const seenImageIds = new Set<string>();

        for (const shot of sortedEpisodeShots) {
          const shotNode = shotNodeByShotId.get(shot.id);
          if (!shotNode) continue;
          const linkedFrames = edges
            .filter((e) => e.target === shotNode.id)
            .map((e) => {
              const imgNode = imageNodesById.get(e.source);
              if (!imgNode || !resolveImageAssetUrl(imgNode)) return null;
              return {
                imgNode,
                anchor: readImageEdgeAnchor(
                  e.data as Record<string, unknown> | undefined
                ),
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)
            .sort((a, b) => a.anchor.position - b.anchor.position);

          for (const { imgNode, anchor } of linkedFrames) {
            const url = resolveImageAssetUrl(imgNode);
            if (seenImageIds.has(imgNode.id) || !url) continue;
            seenImageIds.add(imgNode.id);
            const roleLabel = formatFrameAnchorLabel(
              anchor.role,
              anchor.position
            );
            previewGallery.push({
              nodeId: imgNode.id,
              url,
              title: imgNode.data.label || imgNode.data.filename || "关键帧",
              badge: `${shot.name} · ${roleLabel}`,
            });
          }
        }

        const unlinkedImages = Array.from(imageNodesById.values())
          .filter(
            (imgNode) =>
              Boolean(resolveImageAssetUrl(imgNode)) &&
              !seenImageIds.has(imgNode.id)
          )
          .sort(
            (a, b) =>
              a.position.y - b.position.y || a.position.x - b.position.x
          );
        for (const imgNode of unlinkedImages) {
          const url = resolveImageAssetUrl(imgNode);
          if (!url) continue;
          previewGallery.push({
            nodeId: imgNode.id,
            url,
            title: imgNode.data.label || imgNode.data.filename || "图片",
          });
        }

        const autoHandoff = resolveImageNodeAutoHandoff({
          node: effectiveImageNode,
          nodes,
          edges,
          shotsById,
          generationsByShotId,
        });

        return (
          <ImageInspector
            node={effectiveImageNode}
            mirrorSourceLabel={mirrorSourceLabel}
            autoHandoff={autoHandoff}
            targetAspect={targetAspect}
            previewGallery={previewGallery}
            onHighlightNode={onHighlightNode}
            onUpdateNodeData={onUpdateNodeData}
            onDeleteNode={() => onDeleteNode(node.id)}
          />
        );
      }

      if (node.type === "video") {
        const edge = edges.find((e) => e.target === node.id);
        const source = edge ? nodes.find((n) => n.id === edge.source) : undefined;
        const linkedShotId =
          source?.type === "shot" ? source.data.shotId : undefined;
        const linkedShot = linkedShotId ? shotsById.get(linkedShotId) : undefined;
        return (
          <VideoInspector
            node={node}
            shotId={linkedShotId}
            shot={linkedShot}
            targetAspect={targetAspect}
            generations={
              linkedShotId ? generationsByShotId.get(linkedShotId) : undefined
            }
            queue={queue}
            onUpdateShot={onUpdateShot}
            onUpdateNodeData={onUpdateNodeData}
            onUpdateGeneration={onUpdateGeneration}
            onAcceptShotVersion={onAcceptShotVersion}
            onDeleteGeneration={onDeleteGeneration}
            onDeleteNode={() => onDeleteNode(node.id)}
          />
        );
      }
    }

    return null;
  };

  const selectedShotId = (() => {
    if (
      selection?.kind !== "node" ||
      selection.nodeId.startsWith(VIRTUAL_ASSET_PREFIX) ||
      !activeProject ||
      !activeEpisode
    ) {
      return null;
    }
    const node = nodes.find((n) => n.id === selection.nodeId);
    if (node?.type !== "shot") return null;
    return shotsById.has(node.data.shotId) ? node.data.shotId : null;
  })();

  return (
    <aside
      onPointerDownCapture={onBringToFront}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        zIndex,
      }}
      className={cn(
        "fixed flex flex-col overflow-hidden rounded-xl border bg-card shadow-lg shadow-indigo-950/15 transition-opacity duration-200",
        open
          ? "pointer-events-auto opacity-100"
          : "pointer-events-none opacity-0",
        interacting && "select-none"
      )}
      aria-hidden={!open}
      inert={!open}
    >
      {FLOATING_RESIZE_HANDLES.map(({ dir, className }) => (
        <div
          key={dir}
          role="presentation"
          onPointerDown={getResizePointerDown(dir)}
          className={cn("absolute z-20", className)}
        />
      ))}

      <div
        onPointerDown={onDragPointerDown}
        onDoubleClick={(e) => {
          const el = e.target as HTMLElement | null;
          if (el?.closest("button, [data-no-drag]")) return;
          reset();
        }}
        title="拖动移动窗口，双击恢复默认位置与尺寸"
        className="flex h-12 shrink-0 cursor-move select-none items-center justify-between gap-2 border-b px-4 text-sm font-semibold"
      >
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="size-4 text-primary" />
          <span>属性面板</span>
          <GripHorizontal className="size-3.5 text-muted-foreground/50" />
        </div>
        {onClose && (
          <button
            type="button"
            data-no-drag
            onClick={onClose}
            title="隐藏属性面板"
            aria-label="隐藏属性面板"
            className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-4">{renderContent()}</div>
      </ScrollArea>
      {selectedShotId && onEnqueueShot && (
        <div className="shrink-0 border-t bg-card px-4 py-2.5">
          <Button
            size="sm"
            className="w-full gap-1.5"
            onClick={() => onEnqueueShot(selectedShotId)}
          >
            <Play className="size-3 fill-current" />
            生成此镜
          </Button>
        </div>
      )}
    </aside>
  );
});
