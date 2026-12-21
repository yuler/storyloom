import { CharacterAvatar } from "@/components/CharacterAvatar";
import { useState } from "react";
import type { Character } from "@storyloom/shared";
import {
  ChevronDown,
  ChevronRight,
  Film,
  Layers3,
  GripVertical,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CreateCharacterDialog,
  CreateEpisodeDialog,
  CreateProjectDialog,
  type CreateCharacterInput,
  type CreateProjectInput,
} from "@/components/SidebarCreateDialogs";
import type { ProjectWithEpisodes } from "@/lib/api";
import { CHARACTER_DND_MIME, type SelectionTarget } from "@/types/canvas";

interface SidebarProps {
  activeTab: "projects" | "characters";
  onTabChange: (tab: "projects" | "characters") => void;
  projects: ProjectWithEpisodes[];
  characters: Character[];
  activeEpisodeId: string | null;
  selection: SelectionTarget;
  onSelectEpisode: (projectId: string, episodeId: string) => void;
  onSelectProject: (projectId: string) => void;
  onSelectCharacter: (characterId: string) => void;
  onCreateProject: (data: CreateProjectInput) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onCreateEpisode: (projectId: string, name: string) => Promise<void>;
  onDeleteEpisode: (episodeId: string) => Promise<void>;
  onCreateCharacter: (data: CreateCharacterInput) => Promise<void>;
  onDeleteCharacter: (characterId: string) => Promise<void>;
}

export function Sidebar({
  activeTab,
  onTabChange,
  projects,
  characters,
  activeEpisodeId,
  selection,
  onSelectEpisode,
  onSelectProject,
  onSelectCharacter,
  onCreateProject,
  onDeleteProject,
  onCreateEpisode,
  onDeleteEpisode,
  onCreateCharacter,
  onDeleteCharacter,
}: SidebarProps) {
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [characterDialogOpen, setCharacterDialogOpen] = useState(false);
  const [episodeDialogProject, setEpisodeDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
  const [collapsedProjects, setCollapsedProjects] = useState<
    Record<string, boolean>
  >({});

  const toggleProject = (id: string) =>
    setCollapsedProjects((prev) => ({ ...prev, [id]: !prev[id] }));

  const nextDefaultName = (base: string, existingNames: string[]) => {
    const taken = new Set(existingNames);
    if (!taken.has(base)) return base;
    let i = 2;
    while (taken.has(`${base} ${i}`)) i += 1;
    return `${base} ${i}`;
  };

  return (
    <aside className="flex h-full w-48 xl:w-56 2xl:w-60 shrink-0 flex-col border-r bg-card">
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b px-4 text-lg font-bold tracking-tight">
        <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
          <Layers3 className="size-4.5" />
        </span>
        Storyloom
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (value === "projects" || value === "characters") {
            onTabChange(value);
          }
        }}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="px-3 pt-3">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger
              value="projects"
              className="gap-1 text-xs data-active:text-primary"
            >
              <Film className="size-3.5" />
              项目
            </TabsTrigger>
            <TabsTrigger
              value="characters"
              className="gap-1 text-xs data-active:text-primary"
            >
              <Users className="size-3.5" />
              角色库
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="projects"
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-1 px-3 py-3">
              <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
                项目 · {projects.length}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="新建项目"
                  onClick={() => setProjectDialogOpen(true)}
                >
                  <Plus />
                </Button>
              </div>
              {projects.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                  暂无项目，先在上方新建一个吧
                </p>
              )}

              {projects.map((project) => {
                const isCollapsed = !!collapsedProjects[project.id];
                const isProjectSelected =
                  selection?.kind === "project" && selection.id === project.id;

                return (
                  <div key={project.id} className="space-y-0.5">
                    <div
                      className={`group flex items-center gap-1 rounded-md px-1.5 py-2 text-[13px] ${
                        isProjectSelected
                          ? "bg-accent text-accent-foreground"
                          : "hover:bg-muted/70"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={isCollapsed ? "展开项目" : "折叠项目"}
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleProject(project.id)}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="size-3.5" />
                        ) : (
                          <ChevronDown className="size-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectProject(project.id)}
                        title={project.name}
                        className="flex-1 truncate text-left font-medium"
                      >
                        {project.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteProject(project.id)}
                        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-destructive"
                        title="删除项目"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>

                    {!isCollapsed && (
                      <div className="ml-4 space-y-0.5 border-l pl-2">
                        {project.episodes.map((ep) => {
                          const isActive = ep.id === activeEpisodeId;
                          return (
                            <div
                              key={ep.id}
                              className={`group flex items-center gap-1 rounded-md px-2 py-2 text-[13px] ${
                                isActive
                                  ? "bg-accent font-semibold text-primary"
                                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectEpisode(project.id, ep.id)
                                }
                                title={ep.name}
                                className="flex-1 truncate text-left"
                              >
                                {ep.name}
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDeleteEpisode(ep.id)}
                                className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-destructive"
                                title="删除分集"
                              >
                                <Trash2 className="size-3" />
                              </button>
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          className="flex items-center gap-1 px-2 py-1.5 text-xs text-muted-foreground hover:text-primary"
                          onClick={() => setEpisodeDialogProject(project)}
                        >
                          <Plus className="size-3" /> 新建分集
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mx-3 space-y-1 border-t py-3">
              <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
                角色库 · {characters.length}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="新建角色"
                  onClick={() => setCharacterDialogOpen(true)}
                >
                  <Plus />
                </Button>
              </div>
              {characters.map((character) => {
                const image =
                  character.images.find((item) => item.isDefault) ??
                  character.images[0];
                return (
                  <button
                    type="button"
                    key={character.id}
                    draggable
                    title={`${character.name} · 拖入画布或点击查看`}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(
                        CHARACTER_DND_MIME,
                        character.id
                      );
                      event.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => onSelectCharacter(character.id)}
                    className="flex w-full cursor-grab items-center gap-2 rounded-lg px-1 py-1.5 text-[13px] hover:bg-muted active:cursor-grabbing"
                  >
                    <div className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full border bg-accent text-primary">
                      {image?.assetUrl ? (
                        <CharacterAvatar image={image} alt="" />
                      ) : (
                        character.name.slice(0, 1)
                      )}
                    </div>
                    <span className="truncate">{character.name}</span>
                    <GripVertical className="ml-auto size-3.5 shrink-0 text-muted-foreground/60" />
                  </button>
                );
              })}
              <p className="px-1 py-1 text-[11px] text-muted-foreground">
                {characters.length
                  ? "拖动角色到画布即可引用"
                  : "新建角色后可拖入画布"}
              </p>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent
          value="characters"
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="border-b p-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 w-full justify-center gap-1.5 text-xs"
              onClick={() => setCharacterDialogOpen(true)}
            >
              <UserPlus className="size-3.5" />
              新建角色
            </Button>
          </div>

          <div className="border-b bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            点击角色查看形象和设定
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-1.5 p-2">
              {characters.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                  暂无角色，先在上方创建一个角色
                </p>
              )}

              {characters.map((char) => {
                const defaultImg =
                  char.images.find((i) => i.isDefault) ?? char.images[0];
                const isSelected =
                  selection?.kind === "character" && selection.id === char.id;

                return (
                  <div
                    key={char.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(CHARACTER_DND_MIME, char.id);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => onSelectCharacter(char.id)}
                    className={`group flex cursor-grab items-center gap-2 rounded-lg border p-1.5 transition-colors active:cursor-grabbing ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-border/70 bg-background hover:bg-muted/60"
                    }`}
                  >
                    <GripVertical className="size-3.5 shrink-0 text-muted-foreground/60" />
                    <div className="size-9 shrink-0 overflow-hidden rounded-md bg-muted">
                      {defaultImg?.assetUrl ? (
                        <CharacterAvatar image={defaultImg} alt={char.name} />
                      ) : (
                        <div className="flex size-full items-center justify-center text-xs font-medium text-muted-foreground">
                          {char.name.slice(0, 1)}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">
                        {char.name}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {char.outfit ||
                          char.description ||
                          `${char.images.length} 张形象图`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteCharacter(char.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-destructive"
                      title="删除角色"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>

      <CreateProjectDialog
        open={projectDialogOpen}
        defaultName={nextDefaultName(
          "未命名项目",
          projects.map((p) => p.name)
        )}
        onOpenChange={setProjectDialogOpen}
        onSubmit={onCreateProject}
      />

      <CreateEpisodeDialog
        project={episodeDialogProject}
        onOpenChange={(open) => {
          if (!open) setEpisodeDialogProject(null);
        }}
        onSubmit={async (projectId, name) => {
          await onCreateEpisode(projectId, name);
          setCollapsedProjects((prev) => ({ ...prev, [projectId]: false }));
        }}
      />

      <CreateCharacterDialog
        open={characterDialogOpen}
        defaultName={nextDefaultName(
          "未命名角色",
          characters.map((c) => c.name)
        )}
        onOpenChange={setCharacterDialogOpen}
        onSubmit={onCreateCharacter}
      />
    </aside>
  );
}
