import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Background,
  BackgroundVariant,
  Panel,
  useStore,
  MiniMap,
  ReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodesChange,
  type Viewport,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  type EnqueueFilter,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";
import {
  AlertCircle,
  Check,
  ChevronRight,
  Filter,
  LayoutList,
  Map,
  Maximize,
  Minus,
  Plus,
  Lock,
  Redo2,
  RotateCw,
  Sparkles,
  Undo2,
  Unlock,
  Upload,
  Users,
  Film,
  Loader2,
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
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ShortcutKbd } from "@/components/ui/kbd";
import type { CanvasSaveStatus } from "@/hooks/useEpisodeCanvas";
import { useRegisterCommandContext } from "@/hooks/useCommandPaletteStore";
import { useHotkeys } from "@/hooks/useHotkeys";
import { withShortcutTitle } from "@/lib/shortcuts";
import { CHARACTER_DND_MIME, type StoryFlowNode } from "@/types/canvas";
import type { CanvasReviewFilter } from "./CanvasContext";
import { isValidStoryloomConnection } from "./canvasRules";
import { CharacterNode } from "./nodes/CharacterNode";
import { ImageNode } from "./nodes/ImageNode";
import {
  ProjectAssetNode,
  VIRTUAL_ASSET_PREFIX,
  type ProjectAssetFlowNode,
  type ProjectAssetNodeData,
} from "./nodes/ProjectAssetNode";
import { ShotNode } from "./nodes/ShotNode";
import { VideoNode } from "./nodes/VideoNode";

const ASSET_CARD_WIDTH = 208;
const ASSET_CARD_STEP = 232;
const ASSET_ROW_OFFSET_Y = 400;
const ZOOM_ACTIVATION_KEYS = ["Meta", "Control"];

const NODE_TYPES: NodeTypes = {
  character: CharacterNode,
  image: ImageNode,
  projectAsset: ProjectAssetNode,
  shot: ShotNode,
  video: VideoNode,
};

interface StoryCanvasProps {
  episodeName: string;
  projectName: string;
  headerStats?: EpisodeHeaderStatsValue | null;
  isLoading?: boolean;
  nodes: StoryFlowNode[];
  edges: Edge[];
  shots: Shot[];
  generationsByShotId: Map<string, GenerationView[]>;
  reviewFilter: CanvasReviewFilter;
  onReviewFilterChange: (next: CanvasReviewFilter) => void;
  /** Episode-linked project assets displayed as isolated read-only cards above the graph. */
  projectAssets?: ProjectAssetNodeData[];
  initialViewport?: Viewport;
  saveStatus: CanvasSaveStatus;
  saveError?: string | null;
  onRetrySave?: () => void;
  onNodesChange: OnNodesChange<StoryFlowNode>;
  onEdgesChange: OnEdgesChange;
  onConnect: (connection: Connection) => void;
  onNodesDelete: (deleted: StoryFlowNode[]) => void;
  onEdgesDelete: (deleted: Edge[]) => void;
  onViewportChange: (viewport: Viewport) => void;
  onSelectNode: (nodeId: string | null) => void;
  highlightedNodeId?: string | null;
  highlightNonce?: number;
  onInspectEpisode: () => void;
  onOpenStoryboard: () => void;
  onOpenPolish: () => void;
  hasStory?: boolean;
  onOpenStory: () => void;
  onOpenStitch: () => void;
  onEnqueueEpisode: (filter: EnqueueFilter) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onArrangeCanvas?: () => void;
  onClearCanvas?: () => void;
  onDropCharacter: (
    characterId: string,
    position: { x: number; y: number }
  ) => void;
  onFocusCharacters?: () => void;
  onImportEpisodeBundle?: (file: File) => void;
}

export const StoryCanvas = memo(function StoryCanvas({
  episodeName,
  projectName,
  headerStats = null,
  isLoading = false,
  nodes,
  edges,
  shots,
  generationsByShotId,
  reviewFilter,
  onReviewFilterChange,
  projectAssets = [],
  initialViewport,
  saveStatus,
  saveError = null,
  onRetrySave,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onNodesDelete,
  onEdgesDelete,
  onViewportChange,
  onSelectNode,
  highlightedNodeId = null,
  highlightNonce = 0,
  onInspectEpisode,
  onOpenStoryboard,
  onOpenPolish,
  hasStory = false,
  onOpenStory,
  onOpenStitch,
  onEnqueueEpisode,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onArrangeCanvas,
  onClearCanvas,
  onDropCharacter,
  onFocusCharacters,
  onImportEpisodeBundle,
}: StoryCanvasProps) {
  const [showMap, setShowMap] = useState(false);
  const [locked, setLocked] = useState(true);
  const [flowMounted, setFlowMounted] = useState(false);
  const [flowReady, setFlowReady] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;
  const { screenToFlowPosition, fitView } = useReactFlow();
  const { confirm, confirmDialog } = useConfirm();

  useRegisterCommandContext(
    "canvas",
    () => ({
      showMap,
      locked,
      canUndo: Boolean(canUndo && onUndo),
      canRedo: Boolean(canRedo && onRedo),
      hasArrange: Boolean(onArrangeCanvas),
      arrangeCanvas: () => onArrangeCanvas?.(),
      fitView: () =>
        void fitView({
          padding: { top: "5%", bottom: "15%", left: "5%", right: "5%" },
        }),
      toggleMap: () => setShowMap((v) => !v),
      toggleLock: () => setLocked((v) => !v),
      openInspector: () => onInspectEpisode(),
      undo: () => onUndo?.(),
      redo: () => onRedo?.(),
    }),
    !isLoading
  );

  useHotkeys(
    [
      {
        key: "a",
        shift: true,
        noModifiers: true,
        enabled: Boolean(onArrangeCanvas),
        preventDefault: true,
        handler: () => onArrangeCanvas?.(),
      },
      {
        key: "m",
        shift: false,
        noModifiers: true,
        preventDefault: true,
        handler: () => setShowMap((v) => !v),
      },
      {
        key: "l",
        shift: true,
        noModifiers: true,
        preventDefault: true,
        handler: () => setLocked((v) => !v),
      },
      {
        key: "i",
        shift: false,
        noModifiers: true,
        preventDefault: true,
        handler: () => onInspectEpisode(),
      },
      {
        key: "e",
        shift: false,
        noModifiers: true,
        enabled: !isLoading,
        preventDefault: true,
        handler: () => onOpenStitch(),
      },
    ],
    { scope: "canvas" }
  );

  // Defer mounting React Flow by two frames so the header + loading overlay paint first.
  useEffect(() => {
    if (isLoading) {
      setFlowMounted(false);
      setFlowReady(false);
      return;
    }
    let cancelled = false;
    let raf2: number | null = null;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (cancelled) return;
        startTransition(() => {
          setFlowMounted(true);
        });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      if (raf2 !== null) cancelAnimationFrame(raf2);
    };
  }, [isLoading]);

  useEffect(() => {
    if (!highlightedNodeId || !flowReady) return;
    void fitView({
      nodes: [{ id: highlightedNodeId }],
      padding: { top: "18%", bottom: "22%", left: "18%", right: "18%" },
      duration: 280,
      maxZoom: 1.2,
    });
  }, [highlightedNodeId, highlightNonce, flowReady, fitView]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes(CHARACTER_DND_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      const characterId = e.dataTransfer.getData(CHARACTER_DND_MIME);
      if (!characterId) return;
      e.preventDefault();
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      onDropCharacter(characterId, {
        x: Math.round(pos.x),
        y: Math.round(pos.y),
      });
    },
    [screenToFlowPosition, onDropCharacter]
  );

  const isValidConnection = useCallback(
    (connection: Edge | Connection) =>
      isValidStoryloomConnection(connection, nodesRef.current, edgesRef.current),
    []
  );

  const handleNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      onSelectNode(node.id);
    },
    [onSelectNode]
  );

  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const persisted = changes.filter(
        (c) => !("id" in c && typeof c.id === "string" && c.id.startsWith(VIRTUAL_ASSET_PREFIX))
      ) as Parameters<OnNodesChange<StoryFlowNode>>[0];
      if (persisted.length > 0) {
        onNodesChange(persisted);
      }
    },
    [onNodesChange]
  );

  const handleBeforeDelete = useCallback(
    async ({ nodes: toDelete }: { nodes: Node[]; edges: Edge[] }) => {
      const shotNodes = toDelete.filter(
        (n): n is StoryFlowNode & { type: "shot" } =>
          !n.id.startsWith(VIRTUAL_ASSET_PREFIX) && n.type === "shot"
      );
      if (shotNodes.length === 0) return true;
      const shotNameById = new globalThis.Map(shots.map((s) => [s.id, s.name]));
      const names = shotNodes
        .map((n) => shotNameById.get(n.data.shotId) ?? n.data.shotId)
        .slice(0, 5);
      const extra =
        shotNodes.length > 5 ? ` 等 ${shotNodes.length} 个分镜` : "";
      return confirm({
        title:
          shotNodes.length === 1
            ? `删除分镜「${names[0]}」`
            : `删除 ${shotNodes.length} 个分镜`,
        description: `将从画布移除并永久删除分镜（${names.join("、")}${extra}）及其关联的生成记录。此操作不可撤销。`,
        confirmLabel: "确认删除",
      });
    },
    [confirm, shots]
  );

  const handleNodesDelete = useCallback(
    (deleted: Node[]) => {
      const persisted = deleted.filter(
        (n) => !n.id.startsWith(VIRTUAL_ASSET_PREFIX)
      ) as StoryFlowNode[];
      if (persisted.length > 0) {
        onNodesDelete(persisted);
      }
    },
    [onNodesDelete]
  );

  const assetNodes = useMemo<ProjectAssetFlowNode[]>(() => {
    if (projectAssets.length === 0) return [];
    const rowWidth =
      (projectAssets.length - 1) * ASSET_CARD_STEP + ASSET_CARD_WIDTH;
    let startX = 80;
    let anchorY = 40;
    if (nodes.length > 0) {
      const minX = Math.min(...nodes.map((n) => n.position.x));
      const maxX = Math.max(
        ...nodes.map(
          (n) =>
            n.position.x +
            (n.measured?.width && n.measured.width > 0 ? n.measured.width : 220)
        )
      );
      startX = Math.round((minX + maxX) / 2 - rowWidth / 2);
      anchorY = Math.min(...nodes.map((n) => n.position.y)) - ASSET_ROW_OFFSET_Y;
    }
    return projectAssets.map((asset, idx) => ({
      id: `${VIRTUAL_ASSET_PREFIX}${asset.projectAssetId}`,
      type: "projectAsset",
      position: { x: startX + idx * ASSET_CARD_STEP, y: anchorY },
      data: asset,
      draggable: false,
      connectable: false,
      selectable: true,
      deletable: false,
    }));
  }, [projectAssets, nodes]);

  const flowNodes = useMemo<Node[]>(
    () => (assetNodes.length > 0 ? [...assetNodes, ...nodes] : nodes),
    [assetNodes, nodes]
  );

  const handlePaneClick = useCallback(
    () => onSelectNode(null),
    [onSelectNode]
  );

  const handleMoveEnd = useCallback(
    (_: MouseEvent | TouchEvent | null, viewport: Viewport) =>
      onViewportChange(viewport),
    [onViewportChange]
  );

  const handleFlowInit = useCallback(() => {
    setFlowReady(true);
  }, []);

  const polishAttentionCount = useMemo(
    () => countPolishAttention(shots, generationsByShotId),
    [shots, generationsByShotId]
  );

  const showCanvasLoading = isLoading || !flowMounted || !flowReady;

  return (
    <div
      ref={wrapperRef}
      className="relative flex min-h-0 flex-1 @container flex-col bg-background"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <header className="@container flex h-14 shrink-0 items-center gap-3 border-b bg-card px-4 text-[13px]">
        <SidebarExpandButton />
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={onInspectEpisode}
            title={`${projectName} / ${episodeName} · 分集设置`}
            className="flex min-w-0 shrink items-center gap-2 hover:text-primary"
          >
            <span className="hidden max-w-[260px] truncate text-muted-foreground @[520px]:block">
              {projectName}
            </span>
            <ChevronRight className="hidden size-3.5 shrink-0 text-muted-foreground @[520px]:block" />
            <span className="truncate font-semibold">{episodeName}</span>
            <Settings2 className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
          <EpisodeHeaderStats stats={headerStats} />
        </div>
        <span
          role="status"
          aria-live="polite"
          title={
            saveStatus === "error"
              ? (saveError ?? "画布保存失败，点击重试")
              : undefined
          }
          className={
            saveStatus === "error"
              ? "flex shrink-0 items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive"
              : saveStatus === "dirty"
                ? "flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400"
                : saveStatus === "saving"
                  ? "flex shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
                  : "flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
          }
        >
          {saveStatus === "error" ? (
            <>
              <AlertCircle className="size-3.5 shrink-0" />
              <span>保存失败</span>
              {onRetrySave && (
                <button
                  type="button"
                  onClick={onRetrySave}
                  className="ml-0.5 inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-semibold underline decoration-destructive/60 underline-offset-2 hover:bg-destructive/15"
                >
                  <RotateCw className="size-3" />
                  重试
                </button>
              )}
            </>
          ) : saveStatus === "saving" ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              <span>保存中</span>
            </>
          ) : saveStatus === "dirty" ? (
            <>
              <span className="size-1.5 rounded-full bg-amber-500" />
              <span>未保存</span>
            </>
          ) : (
            <>
              <Check
                aria-label="已保存"
                className="size-3.5 text-emerald-600"
              />
              <span className="hidden @[620px]:inline">已保存</span>
            </>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <EpisodeViewTabs
            active="canvas"
            attentionCount={polishAttentionCount}
            onSelectStoryboard={onOpenStoryboard}
            onSelectReview={onOpenPolish}
          />
          <EpisodeStoryButton
            hasStory={hasStory}
            disabled={isLoading}
            onClick={onOpenStory}
          />
          <Button
            variant="outline"
            size="sm"
            title={withShortcutTitle("合成成片", "E")}
            disabled={isLoading}
            onClick={onOpenStitch}
          >
            <Film className="text-emerald-600" />
            <span className="hidden @[480px]:inline">合成成片</span>
            <ShortcutKbd keys="E" className="hidden @[640px]:inline-flex" />
          </Button>
          <BatchEnqueueButton
            shots={shots}
            generationsByShotId={generationsByShotId}
            disabled={isLoading}
            hotkey="B"
            onEnqueue={onEnqueueEpisode}
          />
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        {flowMounted && (
          <ReactFlow
            minZoom={0.05}
            proOptions={{ hideAttribution: true }}
            onlyRenderVisibleElements
            panOnScroll
            panOnScrollSpeed={1}
            zoomOnScroll={false}
            zoomOnPinch
            zoomActivationKeyCode={ZOOM_ACTIVATION_KEYS}
            nodesDraggable={!locked}
            nodesConnectable={!locked}
            elementsSelectable={!locked}
            nodes={flowNodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            defaultViewport={initialViewport ?? { x: 0, y: 0, zoom: 1 }}
            onInit={handleFlowInit}
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onBeforeDelete={handleBeforeDelete}
            onNodesDelete={handleNodesDelete}
            onEdgesDelete={onEdgesDelete}
            isValidConnection={isValidConnection}
            onNodeClick={handleNodeClick}
            onPaneClick={handlePaneClick}
            onMoveEnd={handleMoveEnd}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView={!initialViewport && flowNodes.length > 0}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.15}
              color="var(--canvas-dot)"
            />
            {showMap && (
              <MiniMap
                position="top-right"
                pannable
                zoomable
                nodeColor="var(--primary)"
                maskColor="rgba(129, 116, 195, 0.14)"
                style={{ width: 148, height: 94 }}
              />
            )}
            <Panel
              position="bottom-center"
              className="canvas-tools flex items-center gap-0.5 rounded-xl border bg-card p-1.5 shadow-lg shadow-indigo-950/10"
            >
              <div
                className="mr-1 flex items-center gap-0.5 rounded-lg border bg-muted/50 p-0.5 text-[11px]"
                title="按审片状态高亮镜头（不匹配的节点淡化显示）"
              >
                <Filter className="mx-1 size-3 text-muted-foreground" />
                {(
                  [
                    { key: "all", label: "全部" },
                    { key: "needs_rerun", label: "待重跑" },
                    { key: "unreviewed", label: "未审" },
                    { key: "not_ok", label: "未 OK" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onReviewFilterChange(item.key)}
                    className={`rounded-md px-1.5 py-0.5 font-medium transition-colors ${
                      reviewFilter === item.key
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {onUndo && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={withShortcutTitle("撤销", "mod+Z")}
                  aria-label="撤销"
                  disabled={!canUndo}
                  onClick={onUndo}
                >
                  <Undo2 />
                </Button>
              )}
              {onRedo && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={withShortcutTitle("重做", "mod+shift+Z")}
                  aria-label="重做"
                  disabled={!canRedo}
                  onClick={onRedo}
                >
                  <Redo2 />
                </Button>
              )}
              {onArrangeCanvas && (
                <Button
                  variant="ghost"
                  size="sm"
                  title={withShortcutTitle("按分镜顺序重排画布节点位置", "shift+A")}
                  onClick={onArrangeCanvas}
                >
                  <LayoutList />
                  <span>整理</span>
                  <ShortcutKbd keys="shift+A" />
                </Button>
              )}
              {onClearCanvas && (
                <Button
                  variant="ghost"
                  size="sm"
                  title="清空画布"
                  disabled={nodes.length === 0}
                  onClick={onClearCanvas}
                >
                  <Trash2 className="text-destructive" />
                  <span>清空</span>
                </Button>
              )}
              <ZoomTools />
              <Button
                variant="ghost"
                size="icon-sm"
                title={withShortcutTitle("小地图", "M")}
                aria-pressed={showMap}
                onClick={() => setShowMap(!showMap)}
              >
                <Map />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                title={withShortcutTitle(locked ? "解锁节点" : "锁定节点", "shift+L")}
                aria-pressed={locked}
                onClick={() => setLocked(!locked)}
              >
                {locked ? <Lock /> : <Unlock />}
              </Button>
            </Panel>
          </ReactFlow>
        )}

        {!showCanvasLoading && nodes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
            <div className="pointer-events-auto w-full max-w-md rounded-2xl border bg-card/95 p-6 text-center shadow-lg backdrop-blur-xs">
              <h3 className="text-sm font-semibold">画布还是空的</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                从 AI 生成分镜、拖入左侧角色，或导入已有分集包开始创作。
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" onClick={onOpenStoryboard}>
                  <Sparkles className="size-3.5" />
                  生成分镜
                </Button>
                {onFocusCharacters && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onFocusCharacters}
                  >
                    <Users className="size-3.5" />
                    拖入角色
                  </Button>
                )}
                {onImportEpisodeBundle && (
                  <>
                    <input
                      ref={importInputRef}
                      type="file"
                      accept=".zip,application/zip"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) onImportEpisodeBundle(file);
                      }}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => importInputRef.current?.click()}
                    >
                      <Upload className="size-3.5" />
                      导入分集包
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {showCanvasLoading && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-background/95"
            style={{
              backgroundImage:
                "radial-gradient(var(--canvas-dot) 1.15px, transparent 1.15px)",
              backgroundSize: "20px 20px",
            }}
          >
            <Loader2 className="size-5 animate-spin text-primary" />
            <span className="text-xs font-medium text-muted-foreground">
              加载画布中...
            </span>
          </div>
        )}
      </div>
      {confirmDialog}
    </div>
  );
});

function ZoomTools() {
  const zoom = useStore((state) => Math.round(state.transform[2] * 100));
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();

  useHotkeys(
    [
      {
        key: (e) => e.key === "=" || e.key === "+",
        noModifiers: true,
        preventDefault: true,
        handler: () => void zoomIn(),
      },
      {
        key: "-",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => void zoomOut(),
      },
      {
        key: "0",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => void zoomTo(1),
      },
      {
        code: "Digit1",
        noModifiers: true,
        shift: true,
        preventDefault: true,
        handler: () =>
          void fitView({
            padding: { top: "5%", bottom: "15%", left: "5%", right: "5%" },
          }),
      },
    ],
    { scope: "canvas" }
  );

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        title={withShortcutTitle("缩小", "-")}
        onClick={() => void zoomOut()}
      >
        <Minus />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="w-12 tabular-nums"
        title={withShortcutTitle("恢复 100%", "0")}
        onClick={() => void zoomTo(1)}
      >
        {zoom}%
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        title={withShortcutTitle("放大", "=")}
        onClick={() => void zoomIn()}
      >
        <Plus />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        title={withShortcutTitle("适应画布", "shift+1")}
        onClick={() =>
          void fitView({
            padding: { top: "5%", bottom: "15%", left: "5%", right: "5%" },
          })
        }
      >
        <Maximize />
      </Button>
    </>
  );
}
