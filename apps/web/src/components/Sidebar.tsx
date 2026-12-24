import { CharacterAvatar } from "@/components/CharacterAvatar";
import { useRef, useState } from "react";
import { getCharacterAvatarImage, type Character } from "@storyloom/shared";
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Download,
  Film,
  Layers,
  Layers3,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { ProjectAssetsDialog } from "@/components/ProjectAssetsDialog";
import { SidebarCharacterList } from "@/components/SidebarCharacterList";
import { InlineRename } from "@/components/InlineRename";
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
  isUsageActive: boolean;
  onOpenUsage: () => void;
  projects: ProjectWithEpisodes[];
  characters: Character[];
  activeEpisodeId: string | null;
  selection: SelectionTarget;
  onSelectEpisode: (projectId: string, episodeId: string) => void;
  onSelectProject: (projectId: string) => void;
  onSelectCharacter: (characterId: string) => void;
  onCreateProject: (data: CreateProjectInput) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onUpdateProject: (id: string, patch: { name?: string }) => void;
  onArchiveProject: (projectId: string, archived: boolean) => Promise<void>;
  onUpdateEpisode: (id: string, patch: { name?: string }) => void;
  onArchiveEpisode: (episodeId: string, archived: boolean) => Promise<void>;
  onCreateEpisode: (projectId: string, name: string) => Promise<void>;
  onExportEpisode: (episodeId: string, episodeName: string) => void;
  onImportEpisodeBundle: (projectId: string, file: File) => Promise<void>;
  onDeleteEpisode: (episodeId: string) => Promise<void>;
  onCreateCharacter: (data: CreateCharacterInput) => Promise<void>;
  onDeleteCharacter: (characterId: string) => Promise<void>;
  onReorderCharacters: (ids: string[]) => void;
}

export function Sidebar({
  activeTab,
  onTabChange,
  isUsageActive,
  onOpenUsage,
  projects,
  characters,
  activeEpisodeId,
  selection,
  onSelectEpisode,
  onSelectProject,
  onSelectCharacter,
  onCreateProject,
  onDeleteProject,
  onUpdateProject,
  onArchiveProject,
  onUpdateEpisode,
  onArchiveEpisode,
  onCreateEpisode,
  onExportEpisode,
  onImportEpisodeBundle,
  onDeleteEpisode,
  onCreateCharacter,
  onDeleteCharacter,
  onReorderCharacters,
}: SidebarProps) {
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [characterDialogOpen, setCharacterDialogOpen] = useState(false);
  const [episodeDialogProject, setEpisodeDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
  const [assetsDialogProject, setAssetsDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
  const [collapsedProjects, setCollapsedProjects] = useState<
    Record<string, boolean>
  >({});

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showArchivedEpisodes, setShowArchivedEpisodes] = useState<
    Record<string, boolean>
  >({});
  const [importingProjectId, setImportingProjectId] = useState<string | null>(
    null
  );
  const importInputRef = useRef<HTMLInputElement>(null);
  const activeProjects = projects.filter((p) => !p.archivedAt);
  const archivedProjects = projects.filter((p) => p.archivedAt);

  const triggerImportForProject = (projectId: string) => {
    setImportingProjectId(projectId);
    importInputRef.current?.click();
  };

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
                项目 · {activeProjects.length}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="新建项目"
                  onClick={() => setProjectDialogOpen(true)}
                >
                  <Plus />
                </Button>
              </div>
              {activeProjects.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                  暂无项目，先在上方新建一个吧
                </p>
              )}

              {activeProjects.map((project) => {
                const isCollapsed = !!collapsedProjects[project.id];
                const isProjectSelected =
                  selection?.kind === "project" && selection.id === project.id;
                const activeEpisodes = project.episodes.filter(
                  (ep) => !ep.archivedAt
                );
                const archivedEpisodes = project.episodes.filter(
                  (ep) => ep.archivedAt
                );
                const isArchivedEpisodesOpen = !!showArchivedEpisodes[project.id];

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
                      <InlineRename
                        value={project.name}
                        editing={renamingId === project.id}
                        onEditingChange={(v) =>
                          setRenamingId(v ? project.id : null)
                        }
                        onCommit={(name) => onUpdateProject(project.id, { name })}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectProject(project.id)}
                          onDoubleClick={() => setRenamingId(project.id)}
                          title={project.name}
                          className="flex-1 truncate text-left font-medium"
                        >
                          {project.name}
                        </button>
                      </InlineRename>
                      <button
                        type="button"
                        onClick={() => setAssetsDialogProject(project)}
                        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
                        title="项目基础素材库（场景/道具/元素）"
                      >
                        <Layers className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(project.id)}
                        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
                        title="重命名项目"
                      >
                        <Pencil className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onArchiveProject(project.id, true)}
                        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
                        title="归档项目"
                      >
                        <Archive className="size-3" />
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
                        {activeEpisodes.map((ep) => {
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
                              <InlineRename
                                value={ep.name}
                                editing={renamingId === ep.id}
                                onEditingChange={(v) =>
                                  setRenamingId(v ? ep.id : null)
                                }
                                onCommit={(name) =>
                                  onUpdateEpisode(ep.id, { name })
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectEpisode(project.id, ep.id)
                                  }
                                  onDoubleClick={() => setRenamingId(ep.id)}
                                  title={ep.name}
                                  className="flex-1 truncate text-left"
                                >
                                  {ep.name}
                                </button>
                              </InlineRename>
                              <button
                                type="button"
                                onClick={() => onExportEpisode(ep.id, ep.name)}
                                className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
                                title="导出分集包 (.zip)"
                              >
                                <Download className="size-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingId(ep.id)}
                                className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
                                title="重命名分集"
                              >
                                <Pencil className="size-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void onArchiveEpisode(ep.id, true)
                                }
                                className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
                                title="归档分集"
                              >
                                <Archive className="size-3" />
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
                        <div className="flex items-center gap-2 px-2 py-1.5">
                          <button
                            type="button"
                            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                            onClick={() => setEpisodeDialogProject(project)}
                          >
                            <Plus className="size-3" /> 新建分集
                          </button>
                          <button
                            type="button"
                            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                            onClick={() => triggerImportForProject(project.id)}
                            title="从分集包 (.zip) 导入新分集"
                          >
                            <Upload className="size-3" /> 导入
                          </button>
                        </div>
                        {archivedEpisodes.length > 0 && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setShowArchivedEpisodes((prev) => ({
                                  ...prev,
                                  [project.id]: !prev[project.id],
                                }))
                              }
                              className="flex w-full items-center gap-1 px-1 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              {isArchivedEpisodesOpen ? (
                                <ChevronDown className="size-3" />
                              ) : (
                                <ChevronRight className="size-3" />
                              )}
                              已归档 · {archivedEpisodes.length}
                            </button>
                            {isArchivedEpisodesOpen &&
                              archivedEpisodes.map((ep) => {
                                const isActive = ep.id === activeEpisodeId;
                                return (
                                  <div
                                    key={ep.id}
                                    className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-[13px] ${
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
                                      onClick={() =>
                                        void onArchiveEpisode(ep.id, false)
                                      }
                                      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground"
                                      title="取消归档"
                                    >
                                      <ArchiveRestore className="size-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onDeleteEpisode(ep.id)
                                      }
                                      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-destructive"
                                      title="删除分集"
                                    >
                                      <Trash2 className="size-3" />
                                    </button>
                                  </div>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {archivedProjects.length > 0 && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowArchived((v) => !v)}
                    className="flex w-full items-center gap-1 px-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    {showArchived ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronRight className="size-3.5" />
                    )}
                    已归档 · {archivedProjects.length}
                  </button>
                  {showArchived &&
                    archivedProjects.map((project) => (
                      <div
                        key={project.id}
                        className="group flex items-center gap-1 rounded-md px-1.5 py-2 text-[13px] text-muted-foreground hover:bg-muted/70"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectProject(project.id)}
                          title={project.name}
                          className="flex-1 truncate pl-5 text-left"
                        >
                          {project.name}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onArchiveProject(project.id, false)
                          }
                          className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground"
                          title="取消归档"
                        >
                          <ArchiveRestore className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteProject(project.id)}
                          className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-destructive"
                          title="删除项目"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    ))}
                </div>
              )}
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
                const image = getCharacterAvatarImage(character);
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
          <SidebarCharacterList
            characters={characters}
            selection={selection}
            onCreate={() => setCharacterDialogOpen(true)}
            onSelect={onSelectCharacter}
            onDelete={onDeleteCharacter}
            onReorder={onReorderCharacters}
          />
        </TabsContent>
      </Tabs>

      <div className="shrink-0 border-t p-2">
        <button
          type="button"
          onClick={onOpenUsage}
          className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
            isUsageActive
              ? "bg-accent text-primary"
              : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
          }`}
        >
          <BarChart3 className="size-3.5 shrink-0" />
          <span>用量统计</span>
        </button>
      </div>

      <CreateProjectDialog
        open={projectDialogOpen}
        defaultName={nextDefaultName(
          "未命名项目",
          projects.map((p) => p.name)
        )}
        characters={characters}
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

      <ProjectAssetsDialog
        open={Boolean(assetsDialogProject)}
        onOpenChange={(open) => {
          if (!open) setAssetsDialogProject(null);
        }}
        project={assetsDialogProject}
      />

      <input
        ref={importInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetProjectId = importingProjectId;
          e.target.value = "";
          setImportingProjectId(null);
          if (!file || !targetProjectId) return;
          void onImportEpisodeBundle(targetProjectId, file).then(() => {
            setCollapsedProjects((prev) => ({
              ...prev,
              [targetProjectId]: false,
            }));
          });
        }}
      />
    </aside>
  );
}
