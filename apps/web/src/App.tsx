import { useCallback, useEffect, useMemo, useState } from "react";
import type { Character, Shot, ShotMode, VideoDefaults } from "@storyloom/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ReactFlowProvider } from "@xyflow/react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router";
import { CanvasProvider } from "@/components/canvas/CanvasContext";
import { StoryCanvas } from "@/components/canvas/StoryCanvas";
import { InspectorPanel } from "@/components/inspector/InspectorPanel";
import { QueuePanel } from "@/components/QueuePanel";
import { Sidebar } from "@/components/Sidebar";
import { useEpisodeCanvas } from "@/hooks/useEpisodeCanvas";
import { api, type EpisodeDetail } from "@/lib/api";
import type { SelectionTarget } from "@/types/canvas";

const ACTIVE_EPISODE_KEY = "storyloom:activeEpisodeId";

function WorkspaceView() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams<{
    projectId?: string;
    episodeId?: string;
    characterId?: string;
  }>();

  const activeTab: "projects" | "characters" = location.pathname.startsWith(
    "/characters"
  )
    ? "characters"
    : "projects";

  const [lastEpisodeId, setLastEpisodeId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_EPISODE_KEY)
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const activeEpisodeId = params.episodeId ?? lastEpisodeId;

  useEffect(() => {
    if (params.episodeId) {
      setLastEpisodeId(params.episodeId);
      localStorage.setItem(ACTIVE_EPISODE_KEY, params.episodeId);
    }
  }, [params.episodeId]);

  useEffect(() => {
    setSelectedNodeId(null);
  }, [location.pathname]);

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
    if (projects.length === 0) return;
    const allEps = projects.flatMap((p) =>
      p.episodes.map((ep) => ({ projectId: p.id, episodeId: ep.id }))
    );

    if (
      lastEpisodeId &&
      !allEps.some((ep) => ep.episodeId === lastEpisodeId)
    ) {
      setLastEpisodeId(null);
      localStorage.removeItem(ACTIVE_EPISODE_KEY);
    }

    if (location.pathname === "/projects") {
      const target =
        allEps.find((ep) => ep.episodeId === lastEpisodeId) ?? allEps[0];
      if (target) {
        navigate(
          `/projects/${target.projectId}/episodes/${target.episodeId}`,
          { replace: true }
        );
      }
    }
  }, [projects, lastEpisodeId, location.pathname, navigate]);

  const episodeQuery = useQuery({
    queryKey: ["episode", activeEpisodeId],
    queryFn: () => api.episodes.get(activeEpisodeId!),
    enabled: Boolean(activeEpisodeId),
  });

  const activeEpisode = episodeQuery.data ?? null;
  const activeProject = useMemo(
    () =>
      projects.find((p) => p.id === activeEpisode?.projectId) ?? null,
    [projects, activeEpisode]
  );

  const selection: SelectionTarget = useMemo(() => {
    if (selectedNodeId) return { kind: "node", nodeId: selectedNodeId };
    if (params.characterId) {
      return { kind: "character", id: params.characterId };
    }
    if (params.episodeId) return { kind: "episode", id: params.episodeId };
    if (params.projectId) return { kind: "project", id: params.projectId };
    return null;
  }, [selectedNodeId, params.characterId, params.episodeId, params.projectId]);

  const charactersById = useMemo(
    () => new Map<string, Character>(characters.map((c) => [c.id, c])),
    [characters]
  );

  const shotsById = useMemo(
    () =>
      new Map<string, Shot>((activeEpisode?.shots ?? []).map((s) => [s.id, s])),
    [activeEpisode]
  );

  const handleCreateShot = useCallback(
    async (episodeId: string) => {
      const created = await api.shots.create({ episodeId });
      queryClient.setQueryData<EpisodeDetail>(
        ["episode", episodeId],
        (prev) => (prev ? { ...prev, shots: [...prev.shots, created] } : prev)
      );
      return created;
    },
    [queryClient]
  );

  const handleUpdateShot = useCallback(
    (
      shotId: string,
      patch: {
        name?: string;
        prompt?: string;
        mode?: ShotMode;
        modeManual?: boolean;
        seed?: number;
        length?: number | null;
      }
    ) => {
      if (activeEpisodeId) {
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisodeId],
          (prev) =>
            prev
              ? {
                  ...prev,
                  shots: prev.shots.map((s) =>
                    s.id === shotId ? { ...s, ...patch } : s
                  ),
                }
              : prev
        );
      }
      void api.shots.update(shotId, patch).then((updated) => {
        if (!activeEpisodeId) return;
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisodeId],
          (prev) =>
            prev
              ? {
                  ...prev,
                  shots: prev.shots.map((s) =>
                    s.id === shotId ? updated : s
                  ),
                }
              : prev
        );
      });
    },
    [activeEpisodeId, queryClient]
  );

  const handleDeleteShot = useCallback(
    async (shotId: string) => {
      if (activeEpisodeId) {
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisodeId],
          (prev) =>
            prev
              ? { ...prev, shots: prev.shots.filter((s) => s.id !== shotId) }
              : prev
        );
      }
      await api.shots.delete(shotId);
    },
    [activeEpisodeId, queryClient]
  );

  const canvas = useEpisodeCanvas({
    episode: activeEpisode,
    shotsById,
    onCreateShot: handleCreateShot,
    onUpdateShot: handleUpdateShot,
    onDeleteShot: handleDeleteShot,
  });

  const handleTabChange = (tab: "projects" | "characters") => {
    setSelectedNodeId(null);
    if (tab === "characters") {
      navigate("/characters");
      return;
    }
    if (activeProject && activeEpisode) {
      navigate(`/projects/${activeProject.id}/episodes/${activeEpisode.id}`);
    } else {
      navigate("/projects");
    }
  };

  const handleSelectProject = (projectId: string) => {
    setSelectedNodeId(null);
    navigate(`/projects/${projectId}`);
  };

  const handleSelectEpisode = (projectId: string, episodeId: string) => {
    setSelectedNodeId(null);
    setLastEpisodeId(episodeId);
    localStorage.setItem(ACTIVE_EPISODE_KEY, episodeId);
    navigate(`/projects/${projectId}/episodes/${episodeId}`);
  };

  const handleSelectCharacter = (characterId: string) => {
    setSelectedNodeId(null);
    navigate(`/characters/${characterId}`);
  };

  const handleCreateProject = async (name: string) => {
    const created = await api.projects.create({ name });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    navigate(`/projects/${created.id}`);
  };

  const handleUpdateProject = (
    id: string,
    patch: {
      name?: string;
      stylePrefix?: string;
      styleSuffix?: string;
      defaults?: VideoDefaults;
    }
  ) => {
    void api.projects.update(id, patch).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    });
  };

  const handleDeleteProject = async (projectId: string) => {
    await api.projects.delete(projectId);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    if (params.projectId === projectId) {
      navigate("/projects", { replace: true });
    }
  };

  const handleCreateEpisode = async (projectId: string, name: string) => {
    const created = await api.episodes.create(projectId, { name });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    setLastEpisodeId(created.id);
    localStorage.setItem(ACTIVE_EPISODE_KEY, created.id);
    navigate(`/projects/${projectId}/episodes/${created.id}`);
  };

  const handleUpdateEpisode = (
    id: string,
    patch: { name?: string; defaults?: VideoDefaults }
  ) => {
    void api.episodes.update(id, patch).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      void queryClient.invalidateQueries({ queryKey: ["episode", id] });
    });
  };

  const handleDeleteEpisode = async (episodeId: string) => {
    await api.episodes.delete(episodeId);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    if (activeEpisodeId === episodeId) {
      setLastEpisodeId(null);
      localStorage.removeItem(ACTIVE_EPISODE_KEY);
      if (params.episodeId === episodeId) {
        navigate(
          params.projectId ? `/projects/${params.projectId}` : "/projects",
          { replace: true }
        );
      }
    }
  };

  const handleCreateCharacter = async (name: string) => {
    const created = await api.characters.create({ name });
    await queryClient.invalidateQueries({ queryKey: ["characters"] });
    navigate(`/characters/${created.id}`);
  };

  const handleUpdateCharacter = (
    id: string,
    patch: { name?: string; description?: string; outfit?: string }
  ) => {
    void api.characters.update(id, patch).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["characters"] });
    });
  };

  const handleDeleteCharacter = async (id: string) => {
    await api.characters.delete(id);
    await queryClient.invalidateQueries({ queryKey: ["characters"] });
    if (params.characterId === id) {
      navigate("/characters", { replace: true });
    }
  };

  const handleGenerateCharacterPrompts = async (
    characterId: string,
    data: { hint?: string; language?: "en" | "zh" }
  ) => {
    const updated = await api.characters.generatePrompts(characterId, data);
    queryClient.setQueryData<Character[]>(["characters"], (prev) =>
      prev ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated]
    );
    return updated;
  };

  const handleUploadCharacterImage = async (
    characterId: string,
    file: File,
    label: string
  ) => {
    await api.characters.uploadImage(characterId, file, label);
    await queryClient.invalidateQueries({ queryKey: ["characters"] });
  };

  const handleSetDefaultCharacterImage = (
    characterId: string,
    imageId: string
  ) => {
    void api.characters
      .updateImage(characterId, imageId, { isDefault: true })
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["characters"] });
      });
  };

  const handleDeleteCharacterImage = (characterId: string, imageId: string) => {
    void api.characters.deleteImage(characterId, imageId).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["characters"] });
    });
  };

  const canvasContextValue = useMemo(
    () => ({
      charactersById,
      shotsById,
      updateNodeData: canvas.updateNodeData,
    }),
    [charactersById, shotsById, canvas.updateNodeData]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          onTabChange={handleTabChange}
          projects={projects}
          characters={characters}
          activeEpisodeId={activeEpisodeId}
          selection={selection}
          onSelectEpisode={handleSelectEpisode}
          onSelectProject={handleSelectProject}
          onSelectCharacter={handleSelectCharacter}
          onCreateProject={handleCreateProject}
          onDeleteProject={handleDeleteProject}
          onCreateEpisode={handleCreateEpisode}
          onDeleteEpisode={handleDeleteEpisode}
          onCreateCharacter={handleCreateCharacter}
          onDeleteCharacter={handleDeleteCharacter}
        />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeEpisode && activeProject ? (
            <ReactFlowProvider key={activeEpisode.id}>
              <CanvasProvider value={canvasContextValue}>
                <StoryCanvas
                  episodeName={activeEpisode.name}
                  projectName={activeProject.name}
                  nodes={canvas.nodes}
                  edges={canvas.edges}
                  initialViewport={canvas.initialViewport}
                  saveStatus={canvas.saveStatus}
                  onNodesChange={canvas.onNodesChange}
                  onEdgesChange={canvas.onEdgesChange}
                  onConnect={canvas.onConnect}
                  onNodesDelete={canvas.onNodesDelete}
                  onEdgesDelete={canvas.onEdgesDelete}
                  onViewportChange={canvas.onViewportChange}
                  onSelectNode={(nodeId) => setSelectedNodeId(nodeId)}
                  onInspectEpisode={() => {
                    setSelectedNodeId(null);
                    navigate(
                      `/projects/${activeProject.id}/episodes/${activeEpisode.id}`
                    );
                  }}
                  onAddShotNode={async (pos) => {
                    const id = await canvas.addShotNode(pos);
                    if (id) setSelectedNodeId(id);
                  }}
                  onAddImageNode={(pos) => {
                    const id = canvas.addImageNode(pos);
                    setSelectedNodeId(id);
                  }}
                  onAddVideoNode={(pos) => {
                    const id = canvas.addVideoNode(pos);
                    setSelectedNodeId(id);
                  }}
                  onDropCharacter={(charId, pos) => {
                    const id = canvas.addCharacterNode(charId, pos);
                    setSelectedNodeId(id);
                  }}
                />
              </CanvasProvider>
            </ReactFlowProvider>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-muted/20 p-8 text-center">
              <p className="text-sm font-medium">还没有打开的分集画布</p>
              <p className="text-xs text-muted-foreground">
                在左侧「项目」中创建一个项目和分集，即可开始搭建分镜画布。
              </p>
            </div>
          )}
        </main>

        <InspectorPanel
          selection={selection}
          projects={projects}
          activeProject={activeProject}
          activeEpisode={activeEpisode}
          charactersById={charactersById}
          shotsById={shotsById}
          nodes={canvas.nodes}
          edges={canvas.edges}
          deepseekConfigured={healthQuery.data?.deepseekConfigured ?? true}
          onUpdateProject={handleUpdateProject}
          onUpdateEpisode={handleUpdateEpisode}
          onUpdateShot={handleUpdateShot}
          onUpdateCharacter={handleUpdateCharacter}
          onGenerateCharacterPrompts={handleGenerateCharacterPrompts}
          onUploadCharacterImage={handleUploadCharacterImage}
          onSetDefaultCharacterImage={handleSetDefaultCharacterImage}
          onDeleteCharacterImage={handleDeleteCharacterImage}
          onUpdateNodeData={canvas.updateNodeData}
          onDeleteNode={(nodeId) => {
            canvas.deleteNodeById(nodeId);
            if (selectedNodeId === nodeId) setSelectedNodeId(null);
          }}
        />
      </div>

      <QueuePanel />
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/projects" replace />} />
      <Route path="/projects" element={<WorkspaceView />} />
      <Route path="/projects/:projectId" element={<WorkspaceView />} />
      <Route
        path="/projects/:projectId/episodes/:episodeId"
        element={<WorkspaceView />}
      />
      <Route path="/characters" element={<WorkspaceView />} />
      <Route path="/characters/:characterId" element={<WorkspaceView />} />
      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}
