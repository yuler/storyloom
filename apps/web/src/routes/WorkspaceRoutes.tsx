import { Loader2 } from "lucide-react";
import { Navigate, useNavigate, useParams } from "react-router";
import { CharacterWorkspace } from "@/components/characters/CharacterWorkspace";
import { ProjectAssetsView } from "@/components/ProjectAssetsView";
import { ProjectSettingsPage } from "@/components/ProjectSettingsPage";
import { ProjectsLobby } from "@/components/ProjectsLobby";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { setCreateProjectDialogOpen } from "@/hooks/useWorkspacePanels";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { episodePath } from "@/routes/routes";

export function HomeRedirect() {
  const { projects, projectsLoaded, lastEpisodeId, lastProjectId } =
    useWorkspaceContext();

  if (!projectsLoaded) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="relative flex flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center"
      >
        <SidebarExpandButton className="absolute left-4 top-4" />
        <Loader2 className="size-5 animate-spin text-primary" />
        <span className="text-xs font-medium text-muted-foreground">
          加载工作区...
        </span>
      </div>
    );
  }

  const activeProjs = projects.filter((p) => !p.archivedAt);
  const allEps = activeProjs.flatMap((p) =>
    p.episodes
      .filter((ep) => !ep.archivedAt)
      .map((ep) => ({ projectId: p.id, episodeId: ep.id }))
  );

  const targetEp =
    allEps.find((ep) => ep.episodeId === lastEpisodeId) ??
    allEps.find((ep) => ep.projectId === lastProjectId) ??
    allEps[0];

  if (targetEp) {
    return (
      <Navigate
        to={episodePath(targetEp.projectId, targetEp.episodeId, "canvas")}
        replace
      />
    );
  }
  if (activeProjs[0]) {
    return <Navigate to={`/projects/${activeProjs[0].id}/settings`} replace />;
  }
  return <Navigate to="/projects" replace />;
}

export function ProjectRedirect() {
  const { projectId } = useParams<{ projectId: string }>();
  const { projects, projectsLoaded } = useWorkspaceContext();

  if (!projectsLoaded) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="relative flex flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center"
      >
        <SidebarExpandButton className="absolute left-4 top-4" />
        <Loader2 className="size-5 animate-spin text-primary" />
        <span className="text-xs font-medium text-muted-foreground">
          加载项目中...
        </span>
      </div>
    );
  }

  const proj = projects.find((p) => p.id === projectId);
  if (!proj) {
    return <Navigate to="/projects" replace />;
  }
  const firstEp = proj.episodes.find((ep) => !ep.archivedAt);
  if (firstEp) {
    return (
      <Navigate to={episodePath(proj.id, firstEp.id, "canvas")} replace />
    );
  }
  return <Navigate to={`/projects/${proj.id}/settings`} replace />;
}

export function EpisodeRedirect() {
  const { projectId, episodeId } = useParams<{
    projectId: string;
    episodeId: string;
  }>();
  if (!projectId || !episodeId) {
    return <Navigate to="/projects" replace />;
  }
  return <Navigate to={episodePath(projectId, episodeId, "canvas")} replace />;
}

export function ProjectsLobbyRoute() {
  const navigate = useNavigate();
  const {
    projects,
    charactersById,
    selectProject,
    projectActions,
  } = useWorkspaceContext();

  return (
    <ProjectsLobby
      projects={projects}
      charactersById={charactersById}
      onOpenProject={selectProject}
      onOpenProjectSettings={(projectId) =>
        navigate(`/projects/${projectId}/settings`)
      }
      onCreateProject={() => setCreateProjectDialogOpen(true)}
      onArchiveProject={projectActions.archiveProject}
      onDeleteProject={projectActions.deleteProject}
    />
  );
}

export function ProjectAssetsRoute() {
  const { activeProject, projectsLoading } = useWorkspaceContext();
  if (!activeProject) {
    return projectsLoading ? null : <Navigate to="/projects" replace />;
  }
  return <ProjectAssetsView project={activeProject} variant="page" />;
}

export function ProjectSettingsRoute() {
  const { activeProject, projectsLoading, characters, projectActions } =
    useWorkspaceContext();
  if (!activeProject) {
    return projectsLoading ? null : <Navigate to="/projects" replace />;
  }
  return (
    <ProjectSettingsPage
      project={activeProject}
      characters={characters}
      onUpdateProject={projectActions.updateProject}
      onArchiveProject={projectActions.archiveProject}
      onDeleteProject={projectActions.deleteProject}
    />
  );
}

export function CharacterRoute({ mode }: { mode: "global" | "project" }) {
  const navigate = useNavigate();
  const { characterId } = useParams<{ characterId?: string }>();
  const {
    characters,
    charactersById,
    activeProject,
    textModelConfigured,
    projectActions,
    selectProject,
    selectProjectCharacter,
    selectGlobalCharacter,
  } = useWorkspaceContext();

  const isProjectMode = mode === "project" && Boolean(activeProject);

  return (
    <CharacterWorkspace
      characters={characters}
      selectedCharacter={
        characterId ? (charactersById.get(characterId) ?? null) : null
      }
      textModelConfigured={textModelConfigured}
      backLabel={
        isProjectMode && activeProject
          ? `返回「${activeProject.name}」`
          : "全部角色"
      }
      onSelectCharacter={(charId) => {
        if (isProjectMode && activeProject) {
          selectProjectCharacter(activeProject.id, charId);
        } else {
          selectGlobalCharacter(charId);
        }
      }}
      onBackToOverview={() => {
        if (isProjectMode && activeProject) {
          selectProject(activeProject.id);
        } else {
          navigate("/characters");
        }
      }}
      onUpdateCharacter={projectActions.updateCharacter}
      onGeneratePrompts={projectActions.generateCharacterPrompts}
      onSavePrompt={projectActions.saveCharacterPrompt}
      onSavePromptGroup={projectActions.saveCharacterPromptGroup}
      onUploadImage={projectActions.uploadCharacterImage}
      onAttachImage={projectActions.attachCharacterImage}
      onRemoveImageSilent={projectActions.removeCharacterImageSilent}
      onRenameImage={projectActions.renameCharacterImage}
      onSetDefaultImage={projectActions.setDefaultCharacterImage}
      onDeleteImage={projectActions.deleteCharacterImage}
    />
  );
}
