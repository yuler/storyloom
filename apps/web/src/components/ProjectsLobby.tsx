import { useState } from "react";
import { getCharacterAvatarImage, type Character } from "@storyloom/shared";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  Film,
  FolderKanban,
  Plus,
  Settings,
  Trash2,
  Users,
} from "lucide-react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ProjectWithEpisodes } from "@/lib/api";

interface ProjectsLobbyProps {
  projects: ProjectWithEpisodes[];
  charactersById: ReadonlyMap<string, Character>;
  onOpenProject: (projectId: string) => void;
  onOpenProjectSettings: (projectId: string) => void;
  onCreateProject: () => void;
  onArchiveProject: (projectId: string, archived: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
}

export function ProjectsLobby({
  projects,
  charactersById,
  onOpenProject,
  onOpenProjectSettings,
  onCreateProject,
  onArchiveProject,
  onDeleteProject,
}: ProjectsLobbyProps) {
  const [showArchived, setShowArchived] = useState(false);

  const activeProjects = projects.filter((p) => !p.archivedAt);
  const archivedProjects = projects.filter((p) => p.archivedAt);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between border-b bg-card px-5">
        <div className="flex items-center gap-2.5">
          <SidebarExpandButton />
          <FolderKanban className="size-4 text-primary" />
          <h1 className="text-sm font-semibold">全部项目</h1>
          <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
            {activeProjects.length}
          </Badge>
        </div>
        <Button
          type="button"
          size="sm"
          className="h-8 gap-1.5 text-xs"
          onClick={onCreateProject}
        >
          <Plus className="size-3.5" />
          新建项目
        </Button>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-[1440px] space-y-6 px-5 py-5">
          {activeProjects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-6 py-16 text-center">
              <div className="mb-3 grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                <Film className="size-5" />
              </div>
              <h2 className="text-sm font-semibold">还没有项目</h2>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                创建一个项目，确定好画风与出场角色，就可以开始规划分集和生成分镜视频了。
              </p>
              <Button
                type="button"
                size="sm"
                className="mt-4 gap-1.5 text-xs"
                onClick={onCreateProject}
              >
                <Plus className="size-3.5" />
                新建第一个项目
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {activeProjects.map((project) => {
                const activeEpisodes = project.episodes.filter(
                  (e) => !e.archivedAt
                );
                const castChars = (project.cast ?? [])
                  .map((m) => charactersById.get(m.characterId))
                  .filter((c): c is Character => Boolean(c));

                return (
                  <div
                    key={project.id}
                    className="group flex flex-col justify-between rounded-xl border bg-card p-4 transition hover:border-primary/50 hover:shadow-sm"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-sm font-semibold group-hover:text-primary">
                            {project.name}
                          </div>
                          {(project.description?.trim() ||
                            project.stylePrefix.trim()) && (
                            <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                              {project.description?.trim() ||
                                project.stylePrefix.trim()}
                            </p>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Film className="size-3" />
                          {activeEpisodes.length} 集
                        </span>
                        <span className="flex items-center gap-1">
                          <Users className="size-3" />
                          {castChars.length} 角色
                        </span>
                      </div>

                      {castChars.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <div className="flex -space-x-1.5">
                            {castChars.slice(0, 5).map((ch) => {
                              const avatar = getCharacterAvatarImage(ch);
                              return (
                                <div
                                  key={ch.id}
                                  title={ch.name}
                                  className="grid size-6 place-items-center overflow-hidden rounded-full border-2 border-card bg-accent text-[10px] font-medium text-primary"
                                >
                                  {avatar?.assetUrl ? (
                                    <CharacterAvatar
                                      image={avatar}
                                      alt={ch.name}
                                    />
                                  ) : (
                                    ch.name.slice(0, 1)
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          {castChars.length > 5 && (
                            <span className="text-[10px] text-muted-foreground">
                              +{castChars.length - 5}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t pt-3">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => onOpenProject(project.id)}
                      >
                        进入项目
                      </Button>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="项目设置"
                          onClick={() => onOpenProjectSettings(project.id)}
                        >
                          <Settings className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="归档项目"
                          onClick={() => void onArchiveProject(project.id, true)}
                        >
                          <Archive className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="删除项目"
                          className="hover:text-destructive"
                          onClick={() => void onDeleteProject(project.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {archivedProjects.length > 0 && (
            <div className="space-y-3 border-t pt-4">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                {showArchived ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                已归档项目 · {archivedProjects.length}
              </button>

              {showArchived && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {archivedProjects.map((project) => (
                    <div
                      key={project.id}
                      className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-muted-foreground">
                          {project.name}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {project.episodes.length} 集
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="取消归档"
                          onClick={() =>
                            void onArchiveProject(project.id, false)
                          }
                        >
                          <ArchiveRestore className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="删除项目"
                          className="hover:text-destructive"
                          onClick={() => void onDeleteProject(project.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
