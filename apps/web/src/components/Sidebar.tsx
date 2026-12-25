import { useMemo, useRef, useState } from "react";
import { getCharacterAvatarImage, type Character } from "@storyloom/shared";
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Download,
  GripVertical,
  Layers,
  Pencil,
  Plus,
  Settings,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { InlineRename } from "@/components/InlineRename";
import { ProjectCharacterPickerDialog } from "@/components/ProjectCharacterPickerDialog";
import { ProjectSwitcher } from "@/components/ProjectSwitcher";
import { SidebarCharacterList } from "@/components/SidebarCharacterList";
import {
  CreateCharacterDialog,
  CreateEpisodeDialog,
  CreateProjectDialog,
  type CreateCharacterInput,
  type CreateProjectInput,
} from "@/components/SidebarCreateDialogs";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ProjectWithEpisodes } from "@/lib/api";
import { CHARACTER_DND_MIME, type SelectionTarget } from "@/types/canvas";

export type SidebarSection =
  | "episode"
  | "project-character"
  | "project-assets"
  | "project-settings"
  | "lobby"
  | "characters"
  | "usage";

interface SidebarProps {
  activeSection: SidebarSection;
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  characters: Character[];
  activeEpisodeId: string | null;
  activeCharacterId: string | null;
  selection: SelectionTarget;
  createProjectDialogOpen: boolean;
  onCreateProjectDialogOpenChange: (open: boolean) => void;
  onSelectProject: (projectId: string) => void;
  onOpenLobby: () => void;
  onSelectEpisode: (projectId: string, episodeId: string) => void;
  onSelectProjectCharacter: (projectId: string, characterId: string) => void;
  onOpenProjectAssets: (projectId: string) => void;
  onOpenProjectSettings: (projectId: string) => void;
  onOpenGlobalCharacters: () => void;
  onSelectGlobalCharacter: (characterId: string) => void;
  onOpenUsage: () => void;
  onCreateProject: (data: CreateProjectInput) => Promise<void>;
  onUpdateEpisode: (id: string, patch: { name?: string }) => void;
  onArchiveEpisode: (episodeId: string, archived: boolean) => Promise<void>;
  onCreateEpisode: (projectId: string, name: string) => Promise<void>;
  onExportEpisode: (episodeId: string, episodeName: string) => void;
  onImportEpisodeBundle: (projectId: string, file: File) => Promise<void>;
  onDeleteEpisode: (episodeId: string) => Promise<void>;
  onCreateCharacter: (data: CreateCharacterInput) => Promise<Character>;
  onQuickCreateCharacter: (data: CreateCharacterInput) => Promise<Character>;
  onAddProjectCharacters: (
    projectId: string,
    characterIds: string[]
  ) => Promise<void>;
  onRemoveProjectCharacter: (
    projectId: string,
    characterId: string
  ) => Promise<void>;
  onDeleteCharacter: (characterId: string) => Promise<void>;
  onReorderCharacters: (ids: string[]) => void;
}

export function Sidebar({
  activeSection,
  projects,
  activeProject,
  characters,
  activeEpisodeId,
  activeCharacterId,
  selection,
  createProjectDialogOpen,
  onCreateProjectDialogOpenChange,
  onSelectProject,
  onOpenLobby,
  onSelectEpisode,
  onSelectProjectCharacter,
  onOpenProjectAssets,
  onOpenProjectSettings,
  onOpenGlobalCharacters,
  onSelectGlobalCharacter,
  onOpenUsage,
  onCreateProject,
  onUpdateEpisode,
  onArchiveEpisode,
  onCreateEpisode,
  onExportEpisode,
  onImportEpisodeBundle,
  onDeleteEpisode,
  onCreateCharacter,
  onQuickCreateCharacter,
  onAddProjectCharacters,
  onRemoveProjectCharacter,
  onDeleteCharacter,
  onReorderCharacters,
}: SidebarProps) {
  const [characterDialogOpen, setCharacterDialogOpen] = useState(false);
  const [characterDialogProject, setCharacterDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [episodeDialogProject, setEpisodeDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [showArchivedEpisodes, setShowArchivedEpisodes] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const charactersById = useMemo(
    () => new Map<string, Character>(characters.map((c) => [c.id, c])),
    [characters]
  );

  const projectCharacters = useMemo(() => {
    if (!activeProject) return [];
    const out: Character[] = [];
    const seen = new Set<string>();
    for (const member of activeProject.cast ?? []) {
      if (seen.has(member.characterId)) continue;
      const ch = charactersById.get(member.characterId);
      if (ch) {
        seen.add(ch.id);
        out.push(ch);
      }
    }
    return out;
  }, [activeProject, charactersById]);

  const activeEpisodes = useMemo(
    () => (activeProject?.episodes ?? []).filter((ep) => !ep.archivedAt),
    [activeProject]
  );
  const archivedEpisodes = useMemo(
    () => (activeProject?.episodes ?? []).filter((ep) => ep.archivedAt),
    [activeProject]
  );

  const nextDefaultName = (base: string, existingNames: string[]) => {
    const taken = new Set(existingNames);
    if (!taken.has(base)) return base;
    let i = 2;
    while (taken.has(`${base} ${i}`)) i += 1;
    return `${base} ${i}`;
  };

  const openCreateCharacterForProject = (project: ProjectWithEpisodes | null) => {
    setCharacterDialogProject(project);
    setCharacterDialogOpen(true);
  };

  return (
    <aside className="flex h-full w-52 xl:w-56 2xl:w-60 shrink-0 flex-col border-r bg-card">
      <ProjectSwitcher
        projects={projects}
        activeProject={activeProject}
        isLobbyActive={activeSection === "lobby"}
        onSelectProject={onSelectProject}
        onOpenLobby={onOpenLobby}
        onOpenCreateProject={() => onCreateProjectDialogOpenChange(true)}
      />

      {activeSection === "characters" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <SidebarCharacterList
            characters={characters}
            selection={selection}
            onCreate={() => openCreateCharacterForProject(null)}
            onSelect={onSelectGlobalCharacter}
            onDelete={onDeleteCharacter}
            onReorder={onReorderCharacters}
          />
        </div>
      ) : activeProject ? (
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-4 px-3 py-3">
            {/* Episodes section */}
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
                <span>分集 · {activeEpisodes.length}</span>
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="从分集包 (.zip) 导入"
                    onClick={() => importInputRef.current?.click()}
                  >
                    <Upload className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="新建分集"
                    onClick={() => setEpisodeDialogProject(activeProject)}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>

              {activeEpisodes.length === 0 && (
                <p className="px-2 py-3 text-xs text-muted-foreground">
                  暂无分集，点击右上角 + 新建
                </p>
              )}

              {activeEpisodes.map((ep) => {
                const isActive =
                  activeSection === "episode" && ep.id === activeEpisodeId;
                return (
                  <div
                    key={ep.id}
                    className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-[13px] ${
                      isActive
                        ? "bg-accent font-semibold text-primary"
                        : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                    }`}
                  >
                    <InlineRename
                      value={ep.name}
                      editing={renamingId === ep.id}
                      onEditingChange={(v) => setRenamingId(v ? ep.id : null)}
                      onCommit={(name) => onUpdateEpisode(ep.id, { name })}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectEpisode(activeProject.id, ep.id)}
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
                      onClick={() => void onArchiveEpisode(ep.id, true)}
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

              {archivedEpisodes.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowArchivedEpisodes((v) => !v)}
                    className="flex w-full items-center gap-1 px-1 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    {showArchivedEpisodes ? (
                      <ChevronDown className="size-3" />
                    ) : (
                      <ChevronRight className="size-3" />
                    )}
                    已归档 · {archivedEpisodes.length}
                  </button>
                  {showArchivedEpisodes &&
                    archivedEpisodes.map((ep) => {
                      const isActive =
                        activeSection === "episode" && ep.id === activeEpisodeId;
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
                              onSelectEpisode(activeProject.id, ep.id)
                            }
                            title={ep.name}
                            className="flex-1 truncate text-left"
                          >
                            {ep.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onArchiveEpisode(ep.id, false)}
                            className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground"
                            title="取消归档"
                          >
                            <ArchiveRestore className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteEpisode(ep.id)}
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

            {/* Project Characters section */}
            <div className="space-y-1 border-t pt-3">
              <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
                <span>本项目角色 · {projectCharacters.length}</span>
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="从全局角色库引入"
                    onClick={() => setPickerOpen(true)}
                  >
                    <UserPlus className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="新建角色（入库并加入本项目）"
                    onClick={() => openCreateCharacterForProject(activeProject)}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>

              {projectCharacters.length === 0 ? (
                <div className="space-y-1.5 rounded-lg border border-dashed px-2.5 py-3 text-center">
                  <p className="text-[11px] text-muted-foreground">
                    尚未关联项目角色
                  </p>
                  <div className="flex items-center justify-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => setPickerOpen(true)}
                    >
                      引入角色
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() =>
                        openCreateCharacterForProject(activeProject)
                      }
                    >
                      新建
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {projectCharacters.map((character) => {
                    const image = getCharacterAvatarImage(character);
                    const isActive =
                      activeSection === "project-character" &&
                      activeCharacterId === character.id;
                    return (
                      <div
                        key={character.id}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData(
                            CHARACTER_DND_MIME,
                            character.id
                          );
                          event.dataTransfer.effectAllowed = "copy";
                        }}
                        className={`group flex cursor-grab items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-[13px] active:cursor-grabbing ${
                          isActive
                            ? "bg-accent font-medium text-primary"
                            : "hover:bg-muted"
                        }`}
                      >
                        <button
                          type="button"
                          title={`${character.name} · 点击编辑或拖入画布`}
                          onClick={() =>
                            onSelectProjectCharacter(
                              activeProject.id,
                              character.id
                            )
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <div className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-full border bg-accent text-xs text-primary">
                            {image?.assetUrl ? (
                              <CharacterAvatar image={image} alt="" />
                            ) : (
                              character.name.slice(0, 1)
                            )}
                          </div>
                          <span className="truncate">{character.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onRemoveProjectCharacter(
                              activeProject.id,
                              character.id
                            )
                          }
                          className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-destructive"
                          title="移出本项目（保留在全局角色库）"
                        >
                          <UserMinus className="size-3.5" />
                        </button>
                        <GripVertical className="size-3.5 shrink-0 text-muted-foreground/50" />
                      </div>
                    );
                  })}
                  <p className="px-1 pt-0.5 text-[11px] text-muted-foreground">
                    拖动角色到画布即可引用
                  </p>
                </>
              )}
            </div>

            {/* Project Workspace Links */}
            <div className="space-y-0.5 border-t pt-3">
              <div className="px-1 pb-1 text-xs font-semibold text-muted-foreground">
                项目工作区
              </div>
              <button
                type="button"
                onClick={() => onOpenProjectAssets(activeProject.id)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                  activeSection === "project-assets"
                    ? "bg-accent text-primary"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                }`}
              >
                <Layers className="size-3.5 shrink-0" />
                <span>项目素材</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenProjectSettings(activeProject.id)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                  activeSection === "project-settings"
                    ? "bg-accent text-primary"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                }`}
              >
                <Settings className="size-3.5 shrink-0" />
                <span>项目设置</span>
              </button>
            </div>
          </div>
        </ScrollArea>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-4 text-center text-xs text-muted-foreground">
          <p>暂无选中项目</p>
          <p className="mt-1 text-[11px]">请在左上角选择或新建项目</p>
        </div>
      )}

      {/* Global footer links */}
      <div className="shrink-0 space-y-0.5 border-t p-2">
        <button
          type="button"
          onClick={onOpenGlobalCharacters}
          className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
            activeSection === "characters"
              ? "bg-accent text-primary"
              : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
          }`}
        >
          <Users className="size-3.5 shrink-0" />
          <span className="flex-1 text-left">全局角色库</span>
          <span className="text-[10px] text-muted-foreground">
            {characters.length}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenUsage}
          className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
            activeSection === "usage"
              ? "bg-accent text-primary"
              : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
          }`}
        >
          <BarChart3 className="size-3.5 shrink-0" />
          <span>用量统计</span>
        </button>
      </div>

      <CreateProjectDialog
        open={createProjectDialogOpen}
        defaultName={nextDefaultName(
          "未命名项目",
          projects.map((p) => p.name)
        )}
        characters={characters}
        onOpenChange={onCreateProjectDialogOpenChange}
        onSubmit={onCreateProject}
        onQuickCreateCharacter={onQuickCreateCharacter}
      />

      <CreateEpisodeDialog
        project={episodeDialogProject}
        onOpenChange={(open) => {
          if (!open) setEpisodeDialogProject(null);
        }}
        onSubmit={async (projectId, name) => {
          await onCreateEpisode(projectId, name);
        }}
      />

      <CreateCharacterDialog
        open={characterDialogOpen}
        defaultName={nextDefaultName(
          "未命名角色",
          characters.map((c) => c.name)
        )}
        projectName={characterDialogProject?.name}
        onOpenChange={(open) => {
          setCharacterDialogOpen(open);
          if (!open) setCharacterDialogProject(null);
        }}
        onSubmit={async (data) => {
          await onCreateCharacter({
            ...data,
            projectId: characterDialogProject?.id,
          });
        }}
      />

      {activeProject && (
        <ProjectCharacterPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          projectName={activeProject.name}
          allCharacters={characters}
          existingCharacterIds={(activeProject.cast ?? []).map(
            (m) => m.characterId
          )}
          onAddExisting={(ids) =>
            onAddProjectCharacters(activeProject.id, ids)
          }
          onCreateNew={(data) =>
            onCreateCharacter({ ...data, projectId: activeProject.id })
          }
        />
      )}

      <input
        ref={importInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file || !activeProject) return;
          void onImportEpisodeBundle(activeProject.id, file);
        }}
      />
    </aside>
  );
}
