import { useEffect, useState } from "react";
import {
  ASPECT_RATIO_PRESETS,
  DEFAULT_VIDEO_PARAMS,
  matchAspectRatioPreset,
  resolveDefaults,
  type Character,
  type Episode,
  type Project,
  type ProjectCastMember,
  type VideoDefaults,
} from "@storyloom/shared";
import { Download, Sparkles } from "lucide-react";
import { CharacterCastEditor } from "@/components/CharacterCastEditor";
import { AspectRatioIcon } from "@/components/shared/AspectRatioBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface DefaultsEditorProps {
  values: VideoDefaults;
  placeholders: {
    width: number;
    height: number;
    length: number;
    steps: number;
    fps: number;
    gpu: string;
  };
  onChange: (next: VideoDefaults) => void;
}

function DefaultsEditor({
  values,
  placeholders,
  onChange,
}: DefaultsEditorProps) {
  const [draft, setDraft] = useState({
    width: values.width != null ? String(values.width) : "",
    height: values.height != null ? String(values.height) : "",
    length: values.length != null ? String(values.length) : "",
    steps: values.steps != null ? String(values.steps) : "",
    fps: values.fps != null ? String(values.fps) : "",
    gpu: values.gpu ?? "",
    ref_image_size: values.ref_image_size ?? "",
  });

  useEffect(() => {
    setDraft({
      width: values.width != null ? String(values.width) : "",
      height: values.height != null ? String(values.height) : "",
      length: values.length != null ? String(values.length) : "",
      steps: values.steps != null ? String(values.steps) : "",
      fps: values.fps != null ? String(values.fps) : "",
      gpu: values.gpu ?? "",
      ref_image_size: values.ref_image_size ?? "",
    });
  }, [values]);

  const commit = (nextDraft = draft) => {
    const out: VideoDefaults = {};
    const numFields = ["width", "height", "length", "steps"] as const;
    for (const k of numFields) {
      const n = Number.parseInt(nextDraft[k], 10);
      if (!Number.isNaN(n) && n > 0) out[k] = n;
    }
    const fpsNum = Number.parseFloat(nextDraft.fps);
    if (!Number.isNaN(fpsNum) && fpsNum > 0) out.fps = fpsNum;
    if (nextDraft.gpu.trim()) out.gpu = nextDraft.gpu.trim();
    if (nextDraft.ref_image_size.trim()) {
      out.ref_image_size = nextDraft.ref_image_size.trim();
    }
    onChange(out);
  };

  const effectiveWidth =
    Number.parseInt(draft.width, 10) || placeholders.width;
  const effectiveHeight =
    Number.parseInt(draft.height, 10) || placeholders.height;
  const activePreset = matchAspectRatioPreset(effectiveWidth, effectiveHeight);

  const applyPreset = (width: number, height: number) => {
    const nextDraft = {
      ...draft,
      width: String(width),
      height: String(height),
    };
    setDraft(nextDraft);
    commit(nextDraft);
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">常用画幅比例</Label>
        <div className="flex flex-wrap gap-1.5">
          {ASPECT_RATIO_PRESETS.map((preset) => {
            const isActive = activePreset?.label === preset.label;
            return (
              <button
                key={preset.label}
                type="button"
                title={`${preset.label} (${preset.width}×${preset.height})`}
                onClick={() => applyPreset(preset.width, preset.height)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors",
                  isActive
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                )}
              >
                <AspectRatioIcon width={preset.width} height={preset.height} />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">宽度 (px)</Label>
          <Input
            type="number"
            value={draft.width}
            placeholder={String(placeholders.width)}
            onChange={(e) => setDraft({ ...draft, width: e.target.value })}
            onBlur={() => commit()}
            className="h-9 bg-background font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">高度 (px)</Label>
          <Input
            type="number"
            value={draft.height}
            placeholder={String(placeholders.height)}
            onChange={(e) => setDraft({ ...draft, height: e.target.value })}
            onBlur={() => commit()}
            className="h-9 bg-background font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">帧数</Label>
          <Input
            type="number"
            value={draft.length}
            placeholder={String(placeholders.length)}
            onChange={(e) => setDraft({ ...draft, length: e.target.value })}
            onBlur={() => commit()}
            className="h-9 bg-background font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">步数</Label>
          <Input
            type="number"
            value={draft.steps}
            placeholder={String(placeholders.steps)}
            onChange={(e) => setDraft({ ...draft, steps: e.target.value })}
            onBlur={() => commit()}
            className="h-9 bg-background font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">帧率 (fps)</Label>
          <Input
            type="number"
            step="0.5"
            value={draft.fps}
            placeholder={String(placeholders.fps)}
            onChange={(e) => setDraft({ ...draft, fps: e.target.value })}
            onBlur={() => commit()}
            className="h-9 bg-background font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">GPU 回退链</Label>
          <Input
            value={draft.gpu}
            placeholder={placeholders.gpu}
            onChange={(e) => setDraft({ ...draft, gpu: e.target.value })}
            onBlur={() => commit()}
            className="h-9 bg-background font-mono text-xs"
          />
        </div>
        <div className="col-span-2 space-y-1">
          <Label className="text-xs text-muted-foreground">参考图尺寸</Label>
          <Input
            value={draft.ref_image_size}
            placeholder="match（留空不传）"
            onChange={(e) =>
              setDraft({ ...draft, ref_image_size: e.target.value })
            }
            onBlur={() => commit()}
            className="h-9 bg-background font-mono text-xs"
          />
        </div>
      </div>
    </div>
  );
}

interface ProjectInspectorProps {
  project: Project;
  characters: Character[];
  onUpdateProject: (
    id: string,
    patch: {
      name?: string;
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
  const [stylePrefix, setStylePrefix] = useState(project.stylePrefix);
  const [styleSuffix, setStyleSuffix] = useState(project.styleSuffix);

  useEffect(() => {
    setName(project.name);
    setStylePrefix(project.stylePrefix);
    setStyleSuffix(project.styleSuffix);
  }, [project.id, project.name, project.stylePrefix, project.styleSuffix]);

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
        <DefaultsEditor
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

      {onOpenStoryboard && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-8 w-full gap-1.5 text-xs"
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
          className="h-8 w-full gap-1.5 text-xs"
          onClick={() => onExportEpisode(episode.id, episode.name)}
        >
          <Download className="size-3.5" />
          导出分集包 (.zip)
        </Button>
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
        <div className="text-xs font-medium">生成参数</div>
        <div className="pb-1 text-xs text-muted-foreground">留空时沿用项目默认值</div>
        <DefaultsEditor
          values={episode.defaults}
          placeholders={inherited}
          onChange={(defaults) => onUpdateEpisode(episode.id, { defaults })}
        />
      </div>
    </div>
  );
}
