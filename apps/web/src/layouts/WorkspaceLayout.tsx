import { useCallback, useEffect, useMemo, useState } from "react";
import type { Character } from "@storyloom/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Outlet,
  useMatch,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router";
import { CollapsiblePane } from "@/components/CollapsiblePane";
import { CommandPaletteController } from "@/components/command/CommandPalette";
import { QueuePanel } from "@/components/QueuePanel";
import { QueryErrorState } from "@/components/shared/QueryErrorState";
import { ShortcutHelpController } from "@/components/ShortcutHelpDialog";
import { Sidebar, type SidebarSection } from "@/components/Sidebar";
import { SidebarToggleProvider } from "@/components/SidebarToggle";
import { useConfirm, type ConfirmOptions } from "@/components/ui/confirm-dialog";
import { useEpisodeActions } from "@/hooks/useEpisodeActions";
import { useGlobalShortcuts } from "@/hooks/useGlobalShortcuts";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import { useProjectActions } from "@/hooks/useProjectActions";
import { QueueEventSync } from "@/hooks/useQueue";
import { api, type ProjectWithEpisodes } from "@/lib/api";
import {
  ACTIVE_EPISODE_KEY,
  ACTIVE_PROJECT_KEY,
  episodePath,
  type EpisodeView,
} from "@/routes/routes";
import type { SelectionTarget } from "@/types/canvas";

export interface WorkspaceContextValue {
  projects: ProjectWithEpisodes[];
  projectsLoaded: boolean;
  projectsLoading: boolean;
  characters: Character[];
  charactersById: Map<string, Character>;
  activeProject: ProjectWithEpisodes | null;
  activeEpisodeId: string | null;
  lastProjectId: string | null;
  lastEpisodeId: string | null;
  textModelConfigured: boolean;
  expandSidebar: () => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  projectActions: ReturnType<typeof useProjectActions>;
  episodeActions: ReturnType<typeof useEpisodeActions>;
  selectProject: (projectId: string) => void;
  selectEpisode: (projectId: string, episodeId: string) => void;
  selectProjectCharacter: (projectId: string, characterId: string) => void;
  selectGlobalCharacter: (characterId: string) => void;
}

export function useWorkspaceContext(): WorkspaceContextValue {
  return useOutletContext<WorkspaceContextValue>();
}

export function WorkspaceLayout() {
  const navigate = useNavigate();
  const params = useParams<{
    projectId?: string;
    episodeId?: string;
    characterId?: string;
    view?: string;
  }>();

  const isUsagePage = Boolean(useMatch("/usage/*"));
  const isStoragePage = Boolean(useMatch("/storage/*"));
  const isLobbyPage = Boolean(useMatch("/projects"));
  const isGlobalCharactersPage = Boolean(useMatch("/characters/*"));
  const isProjectAssetsPage = Boolean(useMatch("/projects/:projectId/assets"));
  const isProjectSettingsPage = Boolean(
    useMatch("/projects/:projectId/settings")
  );
  const isProjectCharacterPage = Boolean(
    useMatch("/projects/:projectId/characters/:characterId")
  );
  const isStoryboardPage = params.view === "storyboard";
  const activeEpisodeView: EpisodeView =
    params.view === "storyboard"
      ? "storyboard"
      : params.view === "review" || params.view === "polish"
        ? "review"
        : "canvas";

  const activeSection: SidebarSection = isUsagePage
    ? "usage"
    : isStoragePage
      ? "storage"
      : isGlobalCharactersPage
      ? "characters"
      : isLobbyPage
        ? "lobby"
        : isProjectAssetsPage
          ? "project-assets"
          : isProjectSettingsPage
            ? "project-settings"
            : isProjectCharacterPage
              ? "project-character"
              : "episode";

  const [lastProjectId, setLastProjectId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_PROJECT_KEY)
  );
  const [lastEpisodeId, setLastEpisodeId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_EPISODE_KEY)
  );
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistedBool(
    "storyloom:sidebarCollapsed",
    false
  );

  const { confirm, confirmDialog } = useConfirm();

  const activeEpisodeId = params.episodeId ?? lastEpisodeId;

  useEffect(() => {
    if (params.projectId) {
      setLastProjectId(params.projectId);
      localStorage.setItem(ACTIVE_PROJECT_KEY, params.projectId);
    }
  }, [params.projectId]);

  useEffect(() => {
    if (params.episodeId) {
      setLastEpisodeId(params.episodeId);
      localStorage.setItem(ACTIVE_EPISODE_KEY, params.episodeId);
    }
  }, [params.episodeId]);

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: api.health,
  });

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: api.projects.list,
  });

  const charactersQuery = useQuery({
    queryKey: ["characters"],
    queryFn: api.characters.list,
  });

  const projects = projectsQuery.data ?? [];
  const characters = charactersQuery.data ?? [];

  useEffect(() => {
    if (!projectsQuery.isFetched || projectsQuery.isError) return;
    const activeProjs = projects.filter((p) => !p.archivedAt);
    const allEps = activeProjs.flatMap((p) =>
      p.episodes
        .filter((ep) => !ep.archivedAt)
        .map((ep) => ({ projectId: p.id, episodeId: ep.id }))
    );

    if (
      lastEpisodeId &&
      !allEps.some((ep) => ep.episodeId === lastEpisodeId)
    ) {
      setLastEpisodeId(null);
      localStorage.removeItem(ACTIVE_EPISODE_KEY);
    }
    if (lastProjectId && !projects.some((p) => p.id === lastProjectId)) {
      setLastProjectId(null);
      localStorage.removeItem(ACTIVE_PROJECT_KEY);
    }
  }, [
    projectsQuery.isFetched,
    projectsQuery.isError,
    projects,
    lastEpisodeId,
    lastProjectId,
  ]);

  const charactersById = useMemo(
    () => new Map<string, Character>(characters.map((c) => [c.id, c])),
    [characters]
  );

  const activeProject = useMemo(() => {
    if (params.projectId) {
      return projects.find((p) => p.id === params.projectId) ?? null;
    }
    if (lastProjectId) {
      return projects.find((p) => p.id === lastProjectId) ?? null;
    }
    return projects.find((p) => !p.archivedAt) ?? null;
  }, [projects, params.projectId, lastProjectId]);

  const selection: SelectionTarget = useMemo(() => {
    if (params.characterId) {
      return { kind: "character", id: params.characterId };
    }
    if (params.episodeId) return { kind: "episode", id: params.episodeId };
    if (params.projectId) return { kind: "project", id: params.projectId };
    return null;
  }, [params.characterId, params.episodeId, params.projectId]);

  const selectProject = useCallback(
    (projectId: string) => {
      setLastProjectId(projectId);
      localStorage.setItem(ACTIVE_PROJECT_KEY, projectId);
      const proj = projects.find((p) => p.id === projectId);
      const firstEp = proj?.episodes.find((ep) => !ep.archivedAt);
      if (firstEp) {
        setLastEpisodeId(firstEp.id);
        localStorage.setItem(ACTIVE_EPISODE_KEY, firstEp.id);
        navigate(episodePath(projectId, firstEp.id, "canvas"));
      } else {
        navigate(`/projects/${projectId}/settings`);
      }
    },
    [navigate, projects]
  );

  const selectEpisode = useCallback(
    (projectId: string, episodeId: string) => {
      setLastProjectId(projectId);
      localStorage.setItem(ACTIVE_PROJECT_KEY, projectId);
      setLastEpisodeId(episodeId);
      localStorage.setItem(ACTIVE_EPISODE_KEY, episodeId);
      navigate(
        episodePath(
          projectId,
          episodeId,
          isStoryboardPage ? "storyboard" : "canvas"
        )
      );
    },
    [isStoryboardPage, navigate]
  );

  const selectProjectCharacter = useCallback(
    (projectId: string, characterId: string) => {
      navigate(`/projects/${projectId}/characters/${characterId}`);
    },
    [navigate]
  );

  const selectGlobalCharacter = useCallback(
    (characterId: string) => {
      navigate(`/characters/${characterId}`);
    },
    [navigate]
  );

  const openLobby = useCallback(() => navigate("/projects"), [navigate]);
  const openProjectAssets = useCallback(
    (projectId: string) => navigate(`/projects/${projectId}/assets`),
    [navigate]
  );
  const openProjectSettings = useCallback(
    (projectId: string) => navigate(`/projects/${projectId}/settings`),
    [navigate]
  );
  const openGlobalCharacters = useCallback(
    () => navigate("/characters"),
    [navigate]
  );
  const openUsage = useCallback(() => navigate("/usage"), [navigate]);
  const openStorage = useCallback(() => navigate("/storage"), [navigate]);

  const projectActions = useProjectActions({
    projects,
    charactersById,
    activeProjectId: activeProject?.id ?? null,
    routeProjectId: params.projectId,
    routeCharacterId: params.characterId,
    isProjectCharacterPage,
    confirm,
    onSelectProject: selectProject,
    setLastProjectId,
    setLastEpisodeId,
  });

  const episodeActions = useEpisodeActions({
    projects,
    activeEpisodeId,
    routeProjectId: params.projectId,
    routeEpisodeId: params.episodeId,
    confirm,
    setLastEpisodeId,
  });

  const handleCreateCharacter = useCallback(
    async (data: Parameters<typeof projectActions.createCharacter>[0]) => {
      const created = await projectActions.createCharacter(data);
      if (data.projectId) {
        navigate(`/projects/${data.projectId}/characters/${created.id}`);
      } else if (isGlobalCharactersPage) {
        navigate(`/characters/${created.id}`);
      }
      return created;
    },
    [isGlobalCharactersPage, navigate, projectActions]
  );

  const expandSidebar = useCallback(
    () => setSidebarCollapsed(false),
    [setSidebarCollapsed]
  );
  const toggleSidebar = useCallback(
    () => setSidebarCollapsed((prev) => !prev),
    [setSidebarCollapsed]
  );
  const switchEpisodeView = useCallback(
    (projectId: string, episodeId: string, view: EpisodeView) => {
      setLastProjectId(projectId);
      localStorage.setItem(ACTIVE_PROJECT_KEY, projectId);
      setLastEpisodeId(episodeId);
      localStorage.setItem(ACTIVE_EPISODE_KEY, episodeId);
      navigate(episodePath(projectId, episodeId, view));
    },
    [navigate]
  );

  useGlobalShortcuts({
    projects,
    activeProject,
    activeEpisodeId,
    onToggleSidebar: toggleSidebar,
    onExpandSidebar: expandSidebar,
    onSelectProject: selectProject,
    onSelectEpisode: selectEpisode,
    onSwitchEpisodeView: switchEpisodeView,
    onOpenLobby: openLobby,
    onOpenGlobalCharacters: openGlobalCharacters,
    onOpenProjectAssets: openProjectAssets,
    onOpenProjectSettings: openProjectSettings,
    onOpenUsage: openUsage,
    onOpenStorage: openStorage,
  });

  const sidebarToggleValue = useMemo(
    () => ({
      collapsed: sidebarCollapsed,
      expand: expandSidebar,
    }),
    [sidebarCollapsed, expandSidebar]
  );

  const outletContext = useMemo<WorkspaceContextValue>(
    () => ({
      projects,
      projectsLoaded: projectsQuery.isFetched,
      projectsLoading: projectsQuery.isPending,
      characters,
      charactersById,
      activeProject,
      activeEpisodeId,
      lastProjectId,
      lastEpisodeId,
      textModelConfigured: healthQuery.data?.textModelConfigured ?? true,
      expandSidebar,
      confirm,
      projectActions,
      episodeActions,
      selectProject,
      selectEpisode,
      selectProjectCharacter,
      selectGlobalCharacter,
    }),
    [
      projects,
      projectsQuery.isFetched,
      projectsQuery.isPending,
      characters,
      charactersById,
      activeProject,
      activeEpisodeId,
      lastProjectId,
      lastEpisodeId,
      healthQuery.data?.textModelConfigured,
      expandSidebar,
      confirm,
      projectActions,
      episodeActions,
      selectProject,
      selectEpisode,
      selectProjectCharacter,
      selectGlobalCharacter,
    ]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <QueueEventSync />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <CollapsiblePane
          side="left"
          storageKey="storyloom:sidebarCollapsed"
          label="侧边栏"
          collapsed={sidebarCollapsed}
          onCollapsedChange={setSidebarCollapsed}
          externalExpandHandle
        >
          <Sidebar
            activeSection={activeSection}
            projects={projects}
            activeProject={activeProject}
            characters={characters}
            activeEpisodeId={activeEpisodeId}
            activeCharacterId={params.characterId ?? null}
            selection={selection}
            onSelectProject={selectProject}
            onOpenLobby={openLobby}
            onSelectEpisode={selectEpisode}
            onSelectProjectCharacter={selectProjectCharacter}
            onOpenProjectAssets={openProjectAssets}
            onOpenProjectSettings={openProjectSettings}
            onOpenGlobalCharacters={openGlobalCharacters}
            onSelectGlobalCharacter={selectGlobalCharacter}
            onOpenUsage={openUsage}
            onOpenStorage={openStorage}
            onCreateProject={projectActions.createProject}
            onUpdateEpisode={episodeActions.updateEpisode}
            onArchiveEpisode={episodeActions.archiveEpisode}
            onCreateEpisode={episodeActions.createEpisode}
            onExportEpisode={episodeActions.exportEpisodeBundle}
            onImportEpisodeBundle={episodeActions.importEpisodeBundle}
            onDeleteEpisode={episodeActions.deleteEpisode}
            onCreateCharacter={handleCreateCharacter}
            onQuickCreateCharacter={projectActions.createCharacter}
            onAddProjectCharacters={projectActions.addProjectCharacters}
            onRemoveProjectCharacter={projectActions.removeProjectCharacter}
            onDeleteCharacter={projectActions.deleteCharacter}
            onReorderCharacters={projectActions.reorderCharacters}
            onReorderProjects={projectActions.reorderProjects}
          />
        </CollapsiblePane>

        <SidebarToggleProvider value={sidebarToggleValue}>
          <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            {projectsQuery.isError ? (
              <QueryErrorState
                title="加载项目列表失败"
                error={projectsQuery.error}
                onRetry={() => void projectsQuery.refetch()}
              />
            ) : (
              <Outlet context={outletContext} />
            )}
          </main>
        </SidebarToggleProvider>
      </div>

      <QueuePanel />

      <ShortcutHelpController />

      <CommandPaletteController
        projects={projects}
        characters={characters}
        activeProject={activeProject}
        activeEpisodeId={activeEpisodeId}
        activeEpisodeView={activeEpisodeView}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        onSelectProject={selectProject}
        onSelectEpisodeInView={switchEpisodeView}
        onSelectProjectCharacter={selectProjectCharacter}
        onSelectGlobalCharacter={selectGlobalCharacter}
        onOpenLobby={openLobby}
        onOpenProjectAssets={openProjectAssets}
        onOpenProjectSettings={openProjectSettings}
        onOpenGlobalCharacters={openGlobalCharacters}
        onOpenUsage={openUsage}
        onOpenStorage={openStorage}
      />

      {confirmDialog}
    </div>
  );
}
