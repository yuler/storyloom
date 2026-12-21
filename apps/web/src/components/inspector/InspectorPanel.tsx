import type {
  Character,
  CharacterImageKind,
  Episode,
  Project,
  Shot,
  ShotMode,
  VideoDefaults,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { SlidersHorizontal, Trash2 } from "lucide-react";
import { inferShotMode } from "@/components/canvas/canvasRules";
import { Button } from "@/components/ui/button";
import { countShotRefImages } from "@/lib/characterRefs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { SelectionTarget, StoryFlowNode } from "@/types/canvas";
import { CharacterInspector } from "./CharacterInspector";
import {
  EpisodeInspector,
  ProjectInspector,
} from "./ProjectEpisodeInspector";
import { ShotInspector } from "./ShotInspector";

interface InspectorPanelProps {
  activeTab: "projects" | "characters";
  selection: SelectionTarget;
  projects: Project[];
  activeProject: Project | null;
  activeEpisode: Episode | null;
  charactersById: Map<string, Character>;
  shotsById: Map<string, Shot>;
  nodes: StoryFlowNode[];
  edges: Edge[];
  deepseekConfigured: boolean;
  onUpdateProject: (
    id: string,
    patch: {
      name?: string;
      stylePrefix?: string;
      styleSuffix?: string;
      defaults?: VideoDefaults;
    }
  ) => void;
  onUpdateEpisode: (
    id: string,
    patch: { name?: string; defaults?: VideoDefaults }
  ) => void;
  onOpenStoryboard?: () => void;
  onEnqueueShot?: (shotId: string) => void;
  onUpdateShot: (
    id: string,
    patch: {
      name?: string;
      prompt?: string;
      mode?: ShotMode;
      modeManual?: boolean;
      seed?: number;
      length?: number | null;
    }
  ) => void;
  onUpdateCharacter: (
    id: string,
    patch: { name?: string; description?: string; outfit?: string }
  ) => void;
  onGenerateCharacterPrompts: (
    characterId: string,
    data: { hint?: string }
  ) => Promise<Character>;
  onUploadCharacterImage: (
    characterId: string,
    file: File,
    label: string,
    kind: CharacterImageKind
  ) => Promise<void>;
  onSetDefaultCharacterImage: (characterId: string, imageId: string) => void;
  onDeleteCharacterImage: (characterId: string, imageId: string) => void;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: (nodeId: string) => void;
}

export function InspectorPanel({
  activeTab,
  selection,
  projects,
  activeProject,
  activeEpisode,
  charactersById,
  shotsById,
  nodes,
  edges,
  deepseekConfigured,
  onUpdateProject,
  onUpdateEpisode,
  onOpenStoryboard,
  onEnqueueShot,
  onUpdateShot,
  onUpdateCharacter,
  onGenerateCharacterPrompts,
  onUploadCharacterImage,
  onSetDefaultCharacterImage,
  onDeleteCharacterImage,
  onUpdateNodeData,
  onDeleteNode,
}: InspectorPanelProps) {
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
        <ProjectInspector project={proj} onUpdateProject={onUpdateProject} />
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
        />
      );
    }

    if (selection.kind === "character") {
      const char = charactersById.get(selection.id);
      if (!char) return null;
      return (
        <CharacterInspector
          character={char}
          deepseekConfigured={deepseekConfigured}
          onUpdateCharacter={onUpdateCharacter}
          onGeneratePrompts={onGenerateCharacterPrompts}
          onUploadImage={onUploadCharacterImage}
          onSetDefaultImage={onSetDefaultCharacterImage}
          onDeleteImage={onDeleteCharacterImage}
        />
      );
    }

    if (selection.kind === "node") {
      const node = nodes.find((n) => n.id === selection.nodeId);
      if (!node) return null;

      if (node.type === "shot" && activeProject && activeEpisode) {
        const shot = shotsById.get(node.data.shotId);
        if (!shot) return null;
        const inferred = inferShotMode(node.id, nodes, edges);
        return (
          <ShotInspector
            project={activeProject}
            episode={activeEpisode}
            shot={shot}
            inferredMode={inferred}
            refImageCount={countShotRefImages(
              node.id,
              nodes,
              edges,
              charactersById
            )}
            onUpdateShot={onUpdateShot}
            onDeleteNode={() => onDeleteNode(node.id)}
            onEnqueue={onEnqueueShot ? () => onEnqueueShot(shot.id) : undefined}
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
            deepseekConfigured={deepseekConfigured}
            nodeImageIds={node.data.imageIds}
            nodeImageId={node.data.imageId}
            onSelectNodeImages={(imageIds) =>
              onUpdateNodeData(node.id, { imageIds, imageId: undefined })
            }
            onRemoveNode={() => onDeleteNode(node.id)}
            onUpdateCharacter={onUpdateCharacter}
            onGeneratePrompts={onGenerateCharacterPrompts}
            onUploadImage={onUploadCharacterImage}
            onSetDefaultImage={onSetDefaultCharacterImage}
            onDeleteImage={onDeleteCharacterImage}
          />
        );
      }

      if (node.type === "image") {
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">图片节点</h3>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-destructive"
                onClick={() => onDeleteNode(node.id)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">标签</Label>
              <Input
                value={node.data.label ?? ""}
                onChange={(e) =>
                  onUpdateNodeData(node.id, { label: e.target.value })
                }
                placeholder="图片名称"
                className="h-8 text-xs"
              />
            </div>
            {node.data.assetUrl && (
              <div className="overflow-hidden rounded-lg border bg-muted">
                <img
                  src={node.data.assetUrl}
                  alt={node.data.label || "图片"}
                  className="w-full object-contain"
                />
              </div>
            )}
          </div>
        );
      }

      if (node.type === "video") {
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">视频节点</h3>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-destructive"
                onClick={() => onDeleteNode(node.id)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">标题</Label>
              <Input
                value={node.data.label ?? ""}
                onChange={(e) =>
                  onUpdateNodeData(node.id, { label: e.target.value })
                }
                placeholder="视频输出"
                className="h-8 text-xs"
              />
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              连接分镜节点后，点分镜上的「生成」入队，在底部队列面板点「开始跑」。每次生成都会在这里的节点上保留一个版本（v1、v2…）。
            </p>
          </div>
        );
      }
    }

    return null;
  };

  return (
    <aside className="flex h-full w-64 xl:w-72 2xl:w-80 shrink-0 flex-col border-l bg-card">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4 text-sm font-semibold">
        <SlidersHorizontal className="size-4 text-primary" />
        属性面板
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-4">{renderContent()}</div>
      </ScrollArea>
    </aside>
  );
}
