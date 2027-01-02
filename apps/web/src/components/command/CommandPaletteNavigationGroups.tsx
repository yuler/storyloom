import { useMemo } from "react";
import type { Character } from "@storyloom/shared";
import {
  BarChart3,
  Check,
  ChevronRight,
  Film,
  FolderKanban,
  FolderPlus,
  HardDrive,
  Keyboard,
  Layers,
  ListVideo,
  PanelLeft,
  Plus,
  Settings,
  UserPlus,
  Users,
} from "lucide-react";
import { CommandShortcutKeys } from "@/components/command/CommandPaletteContextGroups";
import type { PalettePage } from "@/components/command/CommandPaletteSubpages";
import {
  CommandGroup,
  CommandItem,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import {
  requestToggleQueuePanel,
  setShortcutHelpOpen,
  useShowKbdHints,
} from "@/hooks/useShortcutStore";
import {
  requestOpenCreateCharacterDialog,
  requestOpenCreateEpisodeDialog,
  setCreateProjectDialogOpen,
} from "@/hooks/useWorkspacePanels";
import type { ProjectWithEpisodes } from "@/lib/api";
import type { EpisodeView } from "@/routes/routes";

interface CommandPaletteNavigationGroupsProps {
  search: string;
  projects: ProjectWithEpisodes[];
  characters: Character[];
  activeProject: ProjectWithEpisodes | null;
  activeEpisodeId: string | null;
  activeEpisodeView: EpisodeView;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onSelectProject: (projectId: string) => void;
  onSelectEpisodeInView: (
    projectId: string,
    episodeId: string,
    view: EpisodeView
  ) => void;
  onOpenLobby: () => void;
  onOpenProjectAssets: (projectId: string) => void;
  onOpenProjectSettings: (projectId: string) => void;
  onOpenGlobalCharacters: () => void;
  onOpenUsage: () => void;
  onOpenStorage: () => void;
  onPushPage: (page: PalettePage) => void;
  onRunAndClose: (action: () => void) => void;
}

export function CommandPaletteNavigationGroups({
  search,
  projects,
  characters,
  activeProject,
  activeEpisodeId,
  activeEpisodeView,
  sidebarCollapsed,
  onToggleSidebar,
  onSelectProject,
  onSelectEpisodeInView,
  onOpenLobby,
  onOpenProjectAssets,
  onOpenProjectSettings,
  onOpenGlobalCharacters,
  onOpenUsage,
  onOpenStorage,
  onPushPage,
  onRunAndClose,
}: CommandPaletteNavigationGroupsProps) {
  const [showKbd, setShowKbd] = useShowKbdHints();
  const trimmedSearch = search.trim();

  const activeProjects = useMemo(
    () => projects.filter((p) => !p.archivedAt),
    [projects]
  );

  const currentProjectEpisodes = useMemo(
    () =>
      activeProject
        ? activeProject.episodes.filter((ep) => !ep.archivedAt)
        : [],
    [activeProject]
  );

  const otherProjectEpisodes = useMemo(() => {
    if (!trimmedSearch) return [];
    const list: Array<{
      projectId: string;
      projectName: string;
      episodeId: string;
      episodeName: string;
    }> = [];
    for (const proj of activeProjects) {
      if (activeProject && proj.id === activeProject.id) continue;
      for (const ep of proj.episodes) {
        if (ep.archivedAt) continue;
        list.push({
          projectId: proj.id,
          projectName: proj.name,
          episodeId: ep.id,
          episodeName: ep.name,
        });
      }
    }
    return list;
  }, [activeProjects, activeProject, trimmedSearch]);

  return (
    <>
      {activeProject && currentProjectEpisodes.length > 0 ? (
        <>
          <CommandGroup
            heading={`当前项目分集 · ${activeProject.name} (${currentProjectEpisodes.length})`}
          >
            {currentProjectEpisodes.map((episode) => {
              const isCurrent = activeEpisodeId === episode.id;
              return (
                <CommandItem
                  key={episode.id}
                  value={`episode-${episode.id}-${episode.name}`}
                  keywords={[
                    episode.name,
                    activeProject.name,
                    "分集",
                    "episode",
                  ]}
                  onSelect={() =>
                    onRunAndClose(() =>
                      onSelectEpisodeInView(
                        activeProject.id,
                        episode.id,
                        activeEpisodeView
                      )
                    )
                  }
                >
                  <Film className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1 truncate font-medium">
                    {episode.name}
                  </span>
                  {isCurrent ? (
                    <Check className="size-3.5 shrink-0 text-primary" />
                  ) : null}
                </CommandItem>
              );
            })}
          </CommandGroup>
          <CommandSeparator />
        </>
      ) : null}

      {otherProjectEpisodes.length > 0 ? (
        <>
          <CommandGroup heading="其他项目分集">
            {otherProjectEpisodes.map((item) => (
              <CommandItem
                key={item.episodeId}
                value={`other-episode-${item.episodeId}-${item.projectName}-${item.episodeName}`}
                keywords={[
                  item.episodeName,
                  item.projectName,
                  "分集",
                  "episode",
                ]}
                onSelect={() =>
                  onRunAndClose(() =>
                    onSelectEpisodeInView(
                      item.projectId,
                      item.episodeId,
                      activeEpisodeView
                    )
                  )
                }
              >
                <Film className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">{item.episodeName}</span>
                <span className="ml-auto shrink-0 truncate text-xs text-muted-foreground">
                  {item.projectName}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
        </>
      ) : null}

      {activeProjects.length > 0 ? (
        <>
          <CommandGroup heading={`全部项目 (${activeProjects.length})`}>
            {activeProjects.map((project, index) => {
              const isCurrent = activeProject?.id === project.id;
              const epCount = project.episodes.filter(
                (e) => !e.archivedAt
              ).length;
              const castCount = (project.cast ?? []).length;
              return (
                <CommandItem
                  key={project.id}
                  value={`project-${project.id}-${project.name}`}
                  keywords={[
                    project.name,
                    project.description ?? "",
                    "项目",
                    "project",
                  ]}
                  onSelect={() =>
                    onRunAndClose(() => onSelectProject(project.id))
                  }
                >
                  <FolderKanban className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1 truncate font-medium">
                    {project.name}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {epCount} 集 · {castCount} 角色
                  </span>
                  {isCurrent ? (
                    <Check className="size-3.5 shrink-0 text-primary" />
                  ) : index < 9 ? (
                    <CommandShortcut className="ml-1">
                      <CommandShortcutKeys
                        tokens={`ctrl+shift+${index + 1}`}
                      />
                    </CommandShortcut>
                  ) : null}
                </CommandItem>
              );
            })}
          </CommandGroup>
          <CommandSeparator />
        </>
      ) : null}

      <CommandGroup heading="钻取与新建">
        <CommandItem
          value="drill-characters"
          keywords={["character", "cast", "角色", "搜索角色", "人物", "演员"]}
          onSelect={() => onPushPage({ kind: "characters" })}
        >
          <Users className="size-4 text-muted-foreground" />
          <span>搜索角色...</span>
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
            {characters.length}
          </span>
          <CommandShortcut>
            <ChevronRight className="size-3.5 opacity-60" />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="create-project"
          keywords={["new", "create", "project", "新建项目", "创建项目"]}
          onSelect={() =>
            onRunAndClose(() => setCreateProjectDialogOpen(true))
          }
        >
          <FolderPlus className="size-4 text-muted-foreground" />
          <span>新建项目...</span>
        </CommandItem>

        {activeProject ? (
          <CommandItem
            value="create-episode"
            keywords={[
              "new",
              "create",
              "episode",
              "新建分集",
              "创建分集",
              activeProject.name,
            ]}
            onSelect={() =>
              onRunAndClose(() => requestOpenCreateEpisodeDialog())
            }
          >
            <Plus className="size-4 text-muted-foreground" />
            <span>在「{activeProject.name}」新建分集...</span>
          </CommandItem>
        ) : null}

        <CommandItem
          value="create-character"
          keywords={["new", "create", "character", "新建角色", "创建角色"]}
          onSelect={() =>
            onRunAndClose(() => requestOpenCreateCharacterDialog())
          }
        >
          <UserPlus className="size-4 text-muted-foreground" />
          <span>
            {activeProject
              ? `为「${activeProject.name}」新建角色...`
              : "新建全局角色..."}
          </span>
        </CommandItem>
      </CommandGroup>

      <CommandSeparator />

      <CommandGroup heading="页面导航与全局开关">
        <CommandItem
          value="nav-lobby"
          keywords={["lobby", "home", "projects", "全部项目", "大厅", "首页"]}
          onSelect={() => onRunAndClose(onOpenLobby)}
        >
          <FolderKanban className="size-4 text-muted-foreground" />
          <span>全部项目大厅</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens={["G", "H"]} />
          </CommandShortcut>
        </CommandItem>

        {activeProject ? (
          <CommandItem
            value="nav-project-assets"
            keywords={["assets", "素材", "项目素材", "场景", "道具", "元素"]}
            onSelect={() =>
              onRunAndClose(() => onOpenProjectAssets(activeProject.id))
            }
          >
            <Layers className="size-4 text-muted-foreground" />
            <span>项目素材（{activeProject.name}）</span>
            <CommandShortcut>
              <CommandShortcutKeys tokens={["G", "A"]} />
            </CommandShortcut>
          </CommandItem>
        ) : null}

        {activeProject ? (
          <CommandItem
            value="nav-project-settings"
            keywords={["settings", "项目设置", "配置", "风格", "参数"]}
            onSelect={() =>
              onRunAndClose(() => onOpenProjectSettings(activeProject.id))
            }
          >
            <Settings className="size-4 text-muted-foreground" />
            <span>项目设置（{activeProject.name}）</span>
            <CommandShortcut>
              <CommandShortcutKeys tokens={["G", "S"]} />
            </CommandShortcut>
          </CommandItem>
        ) : null}

        <CommandItem
          value="nav-global-characters"
          keywords={["characters", "角色库", "全局角色库"]}
          onSelect={() => onRunAndClose(onOpenGlobalCharacters)}
        >
          <Users className="size-4 text-muted-foreground" />
          <span>全局角色库</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens={["G", "C"]} />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="nav-usage"
          keywords={["usage", "stats", "用量", "用量统计", "colab", "费用"]}
          onSelect={() => onRunAndClose(onOpenUsage)}
        >
          <BarChart3 className="size-4 text-muted-foreground" />
          <span>用量统计</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens={["G", "U"]} />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="nav-storage"
          keywords={["storage", "disk", "存储", "存储统计", "磁盘", "清理"]}
          onSelect={() => onRunAndClose(onOpenStorage)}
        >
          <HardDrive className="size-4 text-muted-foreground" />
          <span>存储统计</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens={["G", "D"]} />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="global-toggle-sidebar"
          keywords={["sidebar", "侧边栏", "折叠", "展开"]}
          onSelect={() => onRunAndClose(onToggleSidebar)}
        >
          <PanelLeft className="size-4 text-muted-foreground" />
          <span>{sidebarCollapsed ? "展开左侧边栏" : "折叠左侧边栏"}</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens="mod+B" />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="global-toggle-queue"
          keywords={["queue", "队列", "渲染队列", "底部面板"]}
          onSelect={() => onRunAndClose(requestToggleQueuePanel)}
        >
          <ListVideo className="size-4 text-muted-foreground" />
          <span>展开 / 收起底部渲染队列</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens="mod+J" />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="global-toggle-kbd"
          keywords={["kbd", "hints", "按键提示", "快捷键提示"]}
          onSelect={() => onRunAndClose(() => setShowKbd(!showKbd))}
        >
          <Keyboard className="size-4 text-muted-foreground" />
          <span>{showKbd ? "隐藏按钮 KBD 提示" : "显示按钮 KBD 提示"}</span>
        </CommandItem>

        <CommandItem
          value="global-shortcuts-help"
          keywords={["shortcuts", "help", "hotkeys", "快捷键", "帮助", "指南"]}
          onSelect={() => onRunAndClose(() => setShortcutHelpOpen(true))}
        >
          <Keyboard className="size-4 text-muted-foreground" />
          <span>查看键盘快捷键帮助</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens="?" />
          </CommandShortcut>
        </CommandItem>
      </CommandGroup>
    </>
  );
}
