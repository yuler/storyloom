import { useCallback, useRef } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  type Connection,
  type Edge,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodesChange,
  type Viewport,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Check,
  Clapperboard,
  Film,
  Image as ImageIcon,
  Loader2,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CHARACTER_DND_MIME,
  type StoryFlowNode,
} from "@/types/canvas";
import { isValidStoryloomConnection } from "./canvasRules";
import { CharacterNode } from "./nodes/CharacterNode";
import { ImageNode } from "./nodes/ImageNode";
import { ShotNode } from "./nodes/ShotNode";
import { VideoNode } from "./nodes/VideoNode";

const NODE_TYPES: NodeTypes = {
  character: CharacterNode,
  image: ImageNode,
  shot: ShotNode,
  video: VideoNode,
};

interface StoryCanvasProps {
  episodeName: string;
  projectName: string;
  nodes: StoryFlowNode[];
  edges: Edge[];
  initialViewport?: Viewport;
  saveStatus: "saved" | "saving" | "dirty";
  onNodesChange: OnNodesChange<StoryFlowNode>;
  onEdgesChange: OnEdgesChange;
  onConnect: (connection: Connection) => void;
  onNodesDelete: (deleted: StoryFlowNode[]) => void;
  onEdgesDelete: (deleted: Edge[]) => void;
  onViewportChange: (viewport: Viewport) => void;
  onSelectNode: (nodeId: string | null) => void;
  onInspectEpisode: () => void;
  onAddShotNode: (position: { x: number; y: number }) => Promise<void>;
  onAddImageNode: (position: { x: number; y: number }) => void;
  onAddVideoNode: (position: { x: number; y: number }) => void;
  onDropCharacter: (
    characterId: string,
    position: { x: number; y: number }
  ) => void;
}

export function StoryCanvas({
  episodeName,
  projectName,
  nodes,
  edges,
  initialViewport,
  saveStatus,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onNodesDelete,
  onEdgesDelete,
  onViewportChange,
  onSelectNode,
  onInspectEpisode,
  onAddShotNode,
  onAddImageNode,
  onAddVideoNode,
  onDropCharacter,
}: StoryCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition } = useReactFlow();

  const getCenterPosition = useCallback(() => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    const jitterX = Math.round((Math.random() - 0.5) * 80);
    const jitterY = Math.round((Math.random() - 0.5) * 80);
    if (!rect) return { x: 240 + jitterX, y: 180 + jitterY };
    const pos = screenToFlowPosition({
      x: rect.left + rect.width / 2 + jitterX,
      y: rect.top + rect.height / 2 + jitterY,
    });
    return { x: Math.round(pos.x), y: Math.round(pos.y) };
  }, [screenToFlowPosition]);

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
      isValidStoryloomConnection(connection, nodes, edges),
    [nodes, edges]
  );

  return (
    <div
      ref={wrapperRef}
      className="relative flex min-h-0 flex-1 flex-col bg-muted/20"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <div className="z-10 flex h-11 shrink-0 items-center justify-between border-b bg-background/95 px-3 backdrop-blur">
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">{projectName}</span>
          <span className="text-muted-foreground">/</span>
          <span className="font-semibold">{episodeName}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-[11px] text-muted-foreground"
            onClick={onInspectEpisode}
          >
            <Settings2 className="size-3" />
            分集设置
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => void onAddShotNode(getCenterPosition())}
          >
            <Clapperboard className="size-3.5 text-violet-500" />
            + 分镜
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => onAddImageNode(getCenterPosition())}
          >
            <ImageIcon className="size-3.5 text-sky-500" />
            + 图片
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => onAddVideoNode(getCenterPosition())}
          >
            <Film className="size-3.5 text-emerald-500" />
            + 视频
          </Button>

          <div className="ml-2 flex items-center gap-1 text-[11px] text-muted-foreground">
            {saveStatus === "saving" ? (
              <>
                <Loader2 className="size-3 animate-spin" />
                保存中
              </>
            ) : saveStatus === "dirty" ? (
              <span>待保存...</span>
            ) : (
              <>
                <Check className="size-3 text-emerald-500" />
                已保存
              </>
            )}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          defaultViewport={initialViewport ?? { x: 0, y: 0, zoom: 1 }}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodesDelete={onNodesDelete}
          onEdgesDelete={onEdgesDelete}
          isValidConnection={isValidConnection}
          onNodeClick={(_, node) => onSelectNode(node.id)}
          onPaneClick={() => onSelectNode(null)}
          onMoveEnd={(_, viewport) => onViewportChange(viewport)}
          deleteKeyCode={["Backspace", "Delete"]}
          fitView={!initialViewport && nodes.length > 0}
        >
          <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
      </div>
    </div>
  );
}
