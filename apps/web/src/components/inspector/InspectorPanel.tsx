import type {
  Character,
  Episode,
  Project,
  Shot,
  ShotMode,
  VideoDefaults,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { Plus, Trash2 } from "lucide-react";
import { inferShotMode } from "@/components/canvas/canvasRules";
import { Button } from "@/components/ui/button";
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
    data: { hint?: string; language?: "en" | "zh" }
  ) => Promise<Character>;
  onUploadCharacterImage: (
    characterId: string,
    file: File,
    label: string
  ) => Promise<void>;
  onSetDefaultCharacterImage: (characterId: string, imageId: string) => void;
  onDeleteCharacterImage: (characterId: string, imageId: string) => void;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: (nodeId: string) => void;
}

export function InspectorPanel({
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
      if (activeProject && activeEpisode) {
        return (
          <EpisodeInspector
            project={activeProject}
            episode={activeEpisode}
            onUpdateEpisode={onUpdateEpisode}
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
            deepseekConfigured={deepseekConfigured}
            nodeImageId={node.data.imageId}
            onSelectNodeImage={(imageId) =>
              onUpdateNodeData(node.id, { imageId })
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
        const versions = node.data.versions ?? [];
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">视频节点（M1 占位）</h3>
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
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">历史版本 ({versions.length})</Label>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 gap-1 px-2 text-[11px]"
                  onClick={() => {
                    const nextIdx = versions.length + 1;
                    const newVer = {
                      id: `mock_v${nextIdx}_${Date.now()}`,
                      label: `v${nextIdx}`,
                      status: "done" as const,
                      createdAt: new Date().toISOString(),
                    };
                    onUpdateNodeData(node.id, {
                      versions: [...versions, newVer],
                      activeVersionId: newVer.id,
                    });
                  }}
                >
                  <Plus className="size-3" />
                  新增模拟版本
                </Button>
              </div>
              <div className="space-y-1">
                {versions.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() =>
                      onUpdateNodeData(node.id, { activeVersionId: v.id })
                    }
                    className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-xs ${
                      v.id === node.data.activeVersionId
                        ? "border-primary bg-primary/5 font-medium"
                        : "hover:bg-muted/60"
                    }`}
                  >
                    <span className="font-mono">{v.label}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {v.status}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      }
    }

    return null;
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l bg-card">
      <div className="flex h-11 shrink-0 items-center border-b px-3 text-xs font-semibold">
        属性面板
      </div>
      <ScrollArea className="flex-1">
        <div className="p-3">{renderContent()}</div>
      </ScrollArea>
    </aside>
  );
}
