import { useEffect, useState } from "react";
import {
  DEFAULT_VIDEO_PARAMS,
  resolveDefaults,
  type Character,
  type Episode,
  type Project,
  type ProjectCastMember,
  type VideoDefaults,
} from "@storyloom/shared";
import { Download, RotateCcw, Sparkles } from "lucide-react";
import { CharacterCastEditor } from "@/components/CharacterCastEditor";
import { VideoDefaultsEditor } from "@/components/inspector/VideoDefaultsEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

interface ProjectInspectorProps {
  project: Project;
  characters: Character[];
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
}

export function ProjectInspector({
  project,
  characters,
  onUpdateProject,
}: ProjectInspectorProps) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [stylePrefix, setStylePrefix] = useState(project.stylePrefix);
  const [styleSuffix, setStyleSuffix] = useState(project.styleSuffix);

  useEffect(() => {
    setName(project.name);
    setDescription(project.description ?? "");
    setStylePrefix(project.stylePrefix);
    setStyleSuffix(project.styleSuffix);
  }, [
    project.id,
    project.name,
    project.description,
    project.stylePrefix,
    project.styleSuffix,
  ]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">项目设置</h3>
        <p className="font-mono text-[11px] text-muted-foreground">
          {project.id}
        </p>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">项目名称</Label>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name.trim() && name.trim() !== project.name) {
              onUpdateProject(project.id, { name: name.trim() });
            }
          }}
          className="h-8 text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">故事简介 / 世界观背景</Label>
        <Textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== (project.description ?? "")) {
              onUpdateProject(project.id, { description });
            }
          }}
          placeholder="描述故事主线、时代背景、核心设定或整体基调..."
          className="text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">风格前缀 (stylePrefix)</Label>
        <Textarea
          rows={2}
          value={stylePrefix}
          onChange={(e) => setStylePrefix(e.target.value)}
          onBlur={() => {
            if (stylePrefix !== project.stylePrefix) {
              onUpdateProject(project.id, { stylePrefix });
            }
          }}
          placeholder="如：2D 国漫搞笑 Q 版动画，"
          className="text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">风格后缀 (styleSuffix)</Label>
        <Textarea
          rows={2}
          value={styleSuffix}
          onChange={(e) => setStyleSuffix(e.target.value)}
          onBlur={() => {
            if (styleSuffix !== project.styleSuffix) {
              onUpdateProject(project.id, { styleSuffix });
            }
          }}
          placeholder="如：无背景音乐。"
          className="text-xs"
        />
      </div>

      <Separator />

      <div className="space-y-2">
        <div>
          <div className="text-xs font-medium">项目常驻角色与默认造型</div>
          <p className="text-[11px] text-muted-foreground">
            为本剧指定默认人物定妆照，新建分集策划时自动继承并可按集覆盖。
          </p>
        </div>
        <CharacterCastEditor
          characters={characters}
          cast={project.cast ?? []}
          onChange={(cast) => onUpdateProject(project.id, { cast })}
        />
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="text-xs font-medium">项目默认生成参数</div>
        <VideoDefaultsEditor
          values={project.defaults}
          placeholders={DEFAULT_VIDEO_PARAMS}
          onChange={(defaults) => onUpdateProject(project.id, { defaults })}
        />
      </div>
    </div>
  );
}

interface EpisodeInspectorProps {
  project: Project;
  episode: Episode;
  onUpdateEpisode: (
    id: string,
    patch: { name?: string; defaults?: VideoDefaults }
  ) => void;
  onOpenStoryboard?: () => void;
  onExportEpisode?: (episodeId: string, episodeName: string) => void;
}

export function EpisodeInspector({
  project,
  episode,
  onUpdateEpisode,
  onOpenStoryboard,
  onExportEpisode,
}: EpisodeInspectorProps) {
  const [name, setName] = useState(episode.name);

  useEffect(() => {
    setName(episode.name);
  }, [episode.id, episode.name]);

  const inherited = resolveDefaults(project);

  return (
    <div className="space-y-4">
      <div>
        <h3 title={episode.id} className="text-base font-semibold">分集设置</h3>
      </div>

      {(onOpenStoryboard || onExportEpisode) && (
        <div className="space-x-2">
          {onOpenStoryboard && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 gap-1.5 px-3 text-xs"
              onClick={onOpenStoryboard}
            >
              <Sparkles className="size-3.5 text-primary" />
              打开 AI 分镜策划
            </Button>
          )}

          {onExportEpisode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-3 text-xs"
              onClick={() => onExportEpisode(episode.id, episode.name)}
            >
              <Download className="size-3.5" />
              导出分集包 (.zip)
            </Button>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label className="text-xs">分集名称</Label>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name.trim() && name.trim() !== episode.name) {
              onUpdateEpisode(episode.id, { name: name.trim() });
            }
          }}
          className="h-8 text-xs"
        />
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-medium">生成参数</div>
          {Object.keys(episode.defaults).length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
              onClick={() => onUpdateEpisode(episode.id, { defaults: {} })}
            >
              <RotateCcw className="size-3" />
              恢复全部默认
            </Button>
          )}
        </div>
        <div className="pb-1 text-xs text-muted-foreground">
          未覆盖项自动沿用项目默认值
        </div>
        <VideoDefaultsEditor
          values={episode.defaults}
          placeholders={inherited}
          inheritMode
          onChange={(defaults) => onUpdateEpisode(episode.id, { defaults })}
        />
      </div>
    </div>
  );
}
