import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Character } from "@storyloom/shared";
import {
  BarChart3,
  HardDrive,
  Keyboard,
  Layers,
  Search,
  Settings,
  Users,
} from "lucide-react";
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
import { SidebarEpisodesSection } from "@/components/sidebar/SidebarEpisodesSection";
import { SidebarProjectCharactersSection } from "@/components/sidebar/SidebarProjectCharactersSection";
import { ShortcutKbd } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import { setCommandPaletteOpen } from "@/hooks/useCommandPaletteStore";
import {
  toggleShortcutHelpOpen,
  useShowKbdHints,
} from "@/hooks/useShortcutStore";
import {
  subscribeCreateCharacterRequest,
  subscribeCreateEpisodeRequest,
  useCreateProjectDialogOpen,
} from "@/hooks/useWorkspacePanels";
import type { ProjectWithEpisodes } from "@/lib/api";
import { withShortcutTitle } from "@/lib/shortcuts";
import type { SelectionTarget } from "@/types/canvas";

export type SidebarSection =
  | "episode"
  | "project-character"
  | "project-assets"
  | "project-settings"
  | "lobby"
  | "characters"
  | "usage"
  | "storage";

interface SidebarProps {
  activeSection: SidebarSection;
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  characters: Character[];
  activeEpisodeId: string | null;
  activeCharacterId: string | null;
  selection: SelectionTarget;
  createProjectDialogOpen?: boolean;
  onCreateProjectDialogOpenChange?: (open: boolean) => void;
  onSelectProject: (projectId: string) => void;
  onOpenLobby: () => void;
  onSelectEpisode: (projectId: string, episodeId: string) => void;
  onSelectProjectCharacter: (projectId: string, characterId: string) => void;
  onOpenProjectAssets: (projectId: string) => void;
  onOpenProjectSettings: (projectId: string) => void;
  onOpenGlobalCharacters: () => void;
  onSelectGlobalCharacter: (characterId: string) => void;
  onOpenUsage: () => void;
  onOpenStorage: () => void;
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
  onReorderProjects?: (ids: string[]) => void;
}

function nextDefaultName(base: string, existingNames: string[]) {
  const taken = new Set(existingNames);
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

export const Sidebar = memo(function Sidebar({
  activeSection,
  projects,
  activeProject,
  characters,
  activeEpisodeId,
  activeCharacterId,
  selection,
  createProjectDialogOpen: createProjectDialogOpenProp,
  onCreateProjectDialogOpenChange: onCreateProjectDialogOpenChangeProp,
  onSelectProject,
  onOpenLobby,
  onSelectEpisode,
  onSelectProjectCharacter,
  onOpenProjectAssets,
  onOpenProjectSettings,
  onOpenGlobalCharacters,
  onSelectGlobalCharacter,
  onOpenUsage,
  onOpenStorage,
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
  onReorderProjects,
}: SidebarProps) {
  const [showKbd, setShowKbd] = useShowKbdHints();
  const [storeDialogOpen, setStoreDialogOpen] = useCreateProjectDialogOpen();
  const createProjectDialogOpen =
    createProjectDialogOpenProp ?? storeDialogOpen;
  const onCreateProjectDialogOpenChange =
    onCreateProjectDialogOpenChangeProp ?? setStoreDialogOpen;
  const [characterDialogOpen, setCharacterDialogOpen] = useState(false);
  const [characterDialogProject, setCharacterDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [episodeDialogProject, setEpisodeDialogProject] =
    useState<ProjectWithEpisodes | null>(null);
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

  const openCreateCharacterForProject = (
    project: ProjectWithEpisodes | null
  ) => {
    setCharacterDialogProject(project);
    setCharacterDialogOpen(true);
  };

  useEffect(() => {
    const unsubEpisode = subscribeCreateEpisodeRequest(() => {
      if (activeProject) {
        setEpisodeDialogProject(activeProject);
      }
    });
    const unsubCharacter = subscribeCreateCharacterRequest(() => {
      openCreateCharacterForProject(
        activeSection === "characters" ? null : activeProject
      );
    });
    return () => {
      unsubEpisode();
      unsubCharacter();
    };
  }, [activeProject, activeSection]);

  return (
    <aside className="flex h-full w-52 xl:w-56 2xl:w-60 shrink-0 flex-col border-r bg-card">
      <ProjectSwitcher
        projects={projects}
        activeProject={activeProject}
        isLobbyActive={activeSection === "lobby"}
        onSelectProject={onSelectProject}
        onOpenLobby={onOpenLobby}
        onOpenCreateProject={() => onCreateProjectDialogOpenChange(true)}
        onReorderProjects={onReorderProjects}
      />

      <div className="shrink-0 border-b px-2.5 py-2">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title={withShortcutTitle("搜索或命令", "mod+K")}
          className="flex w-full items-center gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-muted/80 hover:text-foreground"
        >
          <Search className="size-3.5 shrink-0 opacity-70" />
          <span className="flex-1 truncate text-left">搜索或命令...</span>
          <ShortcutKbd keys="mod+K" alwaysShow />
        </button>
      </div>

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
            <SidebarEpisodesSection
              project={activeProject}
              isEpisodeSection={activeSection === "episode"}
              activeEpisodeId={activeEpisodeId}
              onImportClick={() => importInputRef.current?.click()}
              onCreateEpisodeClick={() => setEpisodeDialogProject(activeProject)}
              onSelectEpisode={onSelectEpisode}
              onUpdateEpisode={onUpdateEpisode}
              onExportEpisode={onExportEpisode}
              onArchiveEpisode={onArchiveEpisode}
              onDeleteEpisode={onDeleteEpisode}
            />

            <SidebarProjectCharactersSection
              projectId={activeProject.id}
              projectCharacters={projectCharacters}
              isProjectCharacterSection={activeSection === "project-character"}
              activeCharacterId={activeCharacterId}
              onOpenPicker={() => setPickerOpen(true)}
              onCreateCharacter={() =>
                openCreateCharacterForProject(activeProject)
              }
              onSelectProjectCharacter={onSelectProjectCharacter}
              onRemoveProjectCharacter={onRemoveProjectCharacter}
            />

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
                <span className="flex-1 text-left">项目素材</span>
                <ShortcutKbd keys={["G", "A"]} />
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
                <span className="flex-1 text-left">项目设置</span>
                <ShortcutKbd keys={["G", "S"]} />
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
          <ShortcutKbd keys={["G", "C"]} />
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
          <span className="flex-1 text-left">用量统计</span>
          <ShortcutKbd keys={["G", "U"]} />
        </button>
        <button
          type="button"
          onClick={onOpenStorage}
          className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
            activeSection === "storage"
              ? "bg-accent text-primary"
              : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
          }`}
        >
          <HardDrive className="size-3.5 shrink-0" />
          <span className="flex-1 text-left">存储统计</span>
          <ShortcutKbd keys={["G", "D"]} />
        </button>
        <div className="flex items-center gap-1 pt-1">
          <button
            type="button"
            onClick={toggleShortcutHelpOpen}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            title="打开快捷键指南 (?)"
          >
            <Keyboard className="size-3.5 shrink-0" />
            <span className="flex-1 truncate text-left">快捷键</span>
            <ShortcutKbd keys="?" alwaysShow />
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={showKbd}
            onClick={() => setShowKbd(!showKbd)}
            title={
              showKbd
                ? "当前已开启按钮 KBD 提示，点击关闭"
                : "当前已隐藏按钮 KBD 提示，点击开启"
            }
            className={`shrink-0 rounded-md border px-2 py-1 font-mono text-[10px] font-medium transition-colors ${
              showKbd
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
            }`}
          >
            KBD
          </button>
        </div>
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
});
