import { useState } from "react";
import type { Character } from "@storyloom/shared";
import {
  ChevronDown,
  ChevronRight,
  Film,
  FolderPlus,
  GripVertical,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  onCreateProject: (name: string) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onCreateEpisode: (projectId: string, name: string) => Promise<void>;
  onDeleteEpisode: (episodeId: string) => Promise<void>;
  onCreateCharacter: (name: string) => Promise<void>;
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
  const [newProjectName, setNewProjectName] = useState("");
  const [newCharName, setNewCharName] = useState("");
  const [addingEpFor, setAddingEpFor] = useState<string | null>(null);
  const [newEpName, setNewEpName] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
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

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const name =
      newProjectName.trim() ||
      nextDefaultName(
        "未命名项目",
        projects.map((p) => p.name)
      );
    try {
      await onCreateProject(name);
      setNewProjectName("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "新建项目失败");
    }
  };

  const handleAddEpisode = async (
    e: React.FormEvent,
    project: ProjectWithEpisodes
  ) => {
    e.preventDefault();
    setActionError(null);
    const name =
      newEpName.trim() || `第 ${project.episodes.length + 1} 集`;
    try {
      await onCreateEpisode(project.id, name);
      setNewEpName("");
      setAddingEpFor(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "新建分集失败");
    }
  };

  const handleAddCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const name =
      newCharName.trim() ||
      nextDefaultName(
        "未命名角色",
        characters.map((c) => c.name)
      );
    try {
      await onCreateCharacter(name);
      setNewCharName("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "新建角色失败");
    }
  };

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r bg-card">
      <div className="flex h-11 items-center justify-between border-b px-3">
        <span className="text-sm font-semibold tracking-tight">Storyloom</span>
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
          M1
        </span>
      </div>

      {actionError && (
        <div className="border-b bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive">
          {actionError}
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (value === "projects" || value === "characters") {
            onTabChange(value);
          }
        }}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="border-b px-2 py-2">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="projects" className="gap-1 text-xs">
              <Film className="size-3.5" />
              项目
            </TabsTrigger>
            <TabsTrigger value="characters" className="gap-1 text-xs">
              <Users className="size-3.5" />
              角色库
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="projects"
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <form onSubmit={handleAddProject} className="flex gap-1.5 border-b p-2">
            <Input
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="新建项目..."
              className="h-7 text-xs"
            />
            <Button
              type="submit"
              size="icon"
              variant="secondary"
              className="size-7 shrink-0"
              title="新建项目"
            >
              <FolderPlus className="size-3.5" />
            </Button>
          </form>

          <ScrollArea className="flex-1">
            <div className="space-y-1 p-2">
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
                      className={`group flex items-center gap-1 rounded-md px-1.5 py-1 text-xs ${
                        isProjectSelected
                          ? "bg-accent text-accent-foreground"
                          : "hover:bg-muted/70"
                      }`}
                    >
                      <button
                        type="button"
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
                        className="flex-1 truncate text-left font-medium"
                      >
                        {project.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingEpFor(project.id);
                          setNewEpName("");
                        }}
                        className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground"
                        title="新增分集"
                      >
                        <Plus className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteProject(project.id)}
                        className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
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
                              className={`group flex items-center gap-1 rounded-md px-2 py-1 text-xs ${
                                isActive
                                  ? "bg-primary/10 font-medium text-primary"
                                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => onSelectEpisode(project.id, ep.id)}
                                className="flex-1 truncate text-left"
                              >
                                {ep.name}
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDeleteEpisode(ep.id)}
                                className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                                title="删除分集"
                              >
                                <Trash2 className="size-3" />
                              </button>
                            </div>
                          );
                        })}

                        {addingEpFor === project.id && (
                          <form
                            onSubmit={(e) => handleAddEpisode(e, project)}
                            className="flex gap-1 pt-1"
                          >
                            <Input
                              autoFocus
                              value={newEpName}
                              onChange={(e) => setNewEpName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setAddingEpFor(null);
                              }}
                              placeholder="分集名称..."
                              className="h-6 text-xs"
                            />
                            <Button
                              type="submit"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                            >
                              添加
                            </Button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent
          value="characters"
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <form onSubmit={handleAddCharacter} className="flex gap-1.5 border-b p-2">
            <Input
              value={newCharName}
              onChange={(e) => setNewCharName(e.target.value)}
              placeholder="新建角色..."
              className="h-7 text-xs"
            />
            <Button
              type="submit"
              size="icon"
              variant="secondary"
              className="size-7 shrink-0"
              title="新建角色"
            >
              <UserPlus className="size-3.5" />
            </Button>
          </form>

          <div className="border-b bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            拖拽角色卡片到中间画布即可引用
          </div>

          <ScrollArea className="flex-1">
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
                        <img
                          src={defaultImg.assetUrl}
                          alt={char.name}
                          className="size-full object-cover"
                        />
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
                        {char.outfit || char.description || `${char.images.length} 张形象图`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteCharacter(char.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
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
    </aside>
  );
}
