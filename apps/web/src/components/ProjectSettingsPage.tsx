import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_VIDEO_PARAMS,
  type Character,
  type Project,
  type ProjectCastMember,
  type VideoDefaults,
} from "@storyloom/shared";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookOpen,
  Check,
  Palette,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import { CharacterCastEditor } from "@/components/CharacterCastEditor";
import { VideoDefaultsEditor } from "@/components/inspector/VideoDefaultsEditor";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface ProjectSettingsPageProps {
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
  onArchiveProject: (projectId: string, archived: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
}

export function ProjectSettingsPage({
  project,
  characters,
  onUpdateProject,
  onArchiveProject,
  onDeleteProject,
}: ProjectSettingsPageProps) {
  const isArchived = Boolean(project.archivedAt);
  const cast = project.cast ?? [];

  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [stylePrefix, setStylePrefix] = useState(project.stylePrefix);
  const [styleSuffix, setStyleSuffix] = useState(project.styleSuffix);
  const [savedVisible, setSavedVisible] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const flashSaved = useCallback(() => {
    setSavedVisible(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedVisible(false);
      savedTimerRef.current = null;
    }, 2000);
  }, []);

  const commitPatch = useCallback(
    (patch: Parameters<ProjectSettingsPageProps["onUpdateProject"]>[1]) => {
      onUpdateProject(project.id, patch);
      flashSaved();
    },
    [flashSaved, onUpdateProject, project.id]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-muted/20">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-5 py-5">
        {/* Page Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <SidebarExpandButton />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight">
                  项目设置 · {project.name}
                </h1>
                <Badge
                  variant="outline"
                  className="font-mono text-[10px] text-muted-foreground"
                >
                  {project.id}
                </Badge>
                {isArchived && (
                  <Badge variant="secondary" className="text-[10px]">
                    已归档
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                管理项目故事背景、全局画风、常驻角色与默认生成参数，修改后自动保存
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {savedVisible && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400"
              >
                <Check className="size-3.5" />
                已保存
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => void onArchiveProject(project.id, !isArchived)}
            >
              {isArchived ? (
                <>
                  <ArchiveRestore className="size-3.5" />
                  取消归档
                </>
              ) : (
                <>
                  <Archive className="size-3.5" />
                  归档项目
                </>
              )}
            </Button>
          </div>
        </header>

        {/* Main 2-Column Content */}
        <div className="grid items-start gap-5 lg:grid-cols-12">
          {/* Left Column: Basic Info + Story Description + Global Style */}
          <div className="space-y-5 lg:col-span-7">
            <section className="space-y-4 rounded-xl border bg-card p-5 shadow-xs">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <BookOpen className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">基本信息与故事简介</h2>
                  <p className="text-xs text-muted-foreground">
                    用于项目大厅展示，并在 AI 分镜策划与基础素材提取时自动作为项目背景上下文
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="project-settings-name" className="text-xs">
                    项目名称
                  </Label>
                  <Input
                    id="project-settings-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => {
                      const trimmed = name.trim();
                      if (trimmed && trimmed !== project.name) {
                        commitPatch({ name: trimmed });
                      } else if (!trimmed) {
                        setName(project.name);
                      }
                    }}
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="project-settings-description"
                    className="text-xs"
                  >
                    故事简介 / 世界观背景
                  </Label>
                  <Textarea
                    id="project-settings-description"
                    rows={6}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    onBlur={() => {
                      if (description !== (project.description ?? "")) {
                        commitPatch({ description });
                      }
                    }}
                    placeholder="描述本作的故事主线、时代背景、核心设定、主要人物关系或整体基调..."
                    className="resize-y text-xs leading-relaxed"
                  />
                </div>
              </div>
            </section>

            <section className="space-y-4 rounded-xl border bg-card p-5 shadow-xs">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Palette className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">全局画风 Prompt</h2>
                  <p className="text-xs text-muted-foreground">
                    自动拼接到本项目的关键帧与视频提示词前后，保持全剧视觉风格一致
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="project-settings-style-prefix"
                    className="text-xs"
                  >
                    风格前缀 (stylePrefix)
                  </Label>
                  <Textarea
                    id="project-settings-style-prefix"
                    rows={3}
                    value={stylePrefix}
                    onChange={(e) => setStylePrefix(e.target.value)}
                    onBlur={() => {
                      if (stylePrefix !== project.stylePrefix) {
                        commitPatch({ stylePrefix });
                      }
                    }}
                    placeholder="如：2D 国漫搞笑 Q 版动画，明快温暖配色，"
                    className="resize-y text-xs leading-relaxed"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="project-settings-style-suffix"
                    className="text-xs"
                  >
                    风格后缀 (styleSuffix)
                  </Label>
                  <Textarea
                    id="project-settings-style-suffix"
                    rows={2}
                    value={styleSuffix}
                    onChange={(e) => setStyleSuffix(e.target.value)}
                    onBlur={() => {
                      if (styleSuffix !== project.styleSuffix) {
                        commitPatch({ styleSuffix });
                      }
                    }}
                    placeholder="如：无背景音乐。"
                    className="resize-y text-xs leading-relaxed"
                  />
                </div>
              </div>
            </section>

            {/* Danger Zone */}
            <section className="space-y-4 rounded-xl border border-destructive/30 bg-card p-5 shadow-xs">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive">
                  <AlertTriangle className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-destructive">
                    危险操作
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    归档或永久删除该项目，请谨慎操作
                  </p>
                </div>
              </div>

              <div className="divide-y rounded-lg border">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                  <div>
                    <div className="text-xs font-medium">
                      {isArchived ? "取消归档项目" : "归档项目"}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {isArchived
                        ? "将项目恢复到活跃项目列表中，所有分集与素材保持不变。"
                        : "将项目移入已归档列表，不会删除分集、分镜或任何媒体文件，随时可恢复。"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 text-xs"
                    onClick={() => void onArchiveProject(project.id, !isArchived)}
                  >
                    {isArchived ? (
                      <>
                        <ArchiveRestore className="size-3.5" />
                        取消归档
                      </>
                    ) : (
                      <>
                        <Archive className="size-3.5" />
                        归档项目
                      </>
                    )}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                  <div>
                    <div className="text-xs font-medium text-destructive">
                      删除项目
                    </div>
                    <p className="text-xs text-muted-foreground">
                      永久删除该项目及其全部分集、分镜、项目素材与生成记录，此操作不可撤销。
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 border-destructive/40 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => void onDeleteProject(project.id)}
                  >
                    <Trash2 className="size-3.5" />
                    删除项目
                  </Button>
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Cast & Default Looks + Default Video Params */}
          <div className="space-y-5 lg:col-span-5">
            <section className="space-y-4 rounded-xl border bg-card p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Users className="size-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">
                        常驻角色与默认造型
                      </h2>
                      <Badge
                        variant="secondary"
                        className="h-5 px-1.5 text-[10px]"
                      >
                        {cast.length} 人
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      为本剧指定默认人物定妆照，新建分集策划时自动继承并可按集覆盖
                    </p>
                  </div>
                </div>
              </div>

              <CharacterCastEditor
                characters={characters}
                cast={cast}
                onChange={(nextCast) => commitPatch({ cast: nextCast })}
              />
            </section>

            <section className="space-y-4 rounded-xl border bg-card p-5 shadow-xs">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <SlidersHorizontal className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">默认生成参数</h2>
                  <p className="text-xs text-muted-foreground">
                    全项目分镜默认沿用此配置，各分集可在分集设置中按需覆盖
                  </p>
                </div>
              </div>

              <VideoDefaultsEditor
                values={project.defaults}
                placeholders={DEFAULT_VIDEO_PARAMS}
                onChange={(defaults) => commitPatch({ defaults })}
              />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
