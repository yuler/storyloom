import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Character,
  CharacterImageKind,
  GenerationView,
  Shot,
  ShotMode,
  VideoDefaults,
} from "@storyloom/shared";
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
import { CharacterWorkspace } from "@/components/characters/CharacterWorkspace";
import { EpisodeStitchDialog } from "@/components/export/EpisodeStitchDialog";
import { InspectorPanel } from "@/components/inspector/InspectorPanel";
import { QueuePanel } from "@/components/QueuePanel";
import { Sidebar } from "@/components/Sidebar";
import { StoryboardPlanner } from "@/components/storyboard/StoryboardPlanner";
import { useEpisodeCanvas } from "@/hooks/useEpisodeCanvas";
import { useEpisodeStoryboard } from "@/hooks/useEpisodeStoryboard";
import { useQueue } from "@/hooks/useQueue";
import { api, type EpisodeDetail } from "@/lib/api";
import { toast } from "@/components/ui/toast";
import type { SelectionTarget } from "@/types/canvas";

const ACTIVE_EPISODE_KEY = "storyloom:activeEpisodeId";

function summarizeSkipped(
  skipped: Array<{ shotName: string; reason: string }>
): string {
  if (skipped.length === 0) return "";
  if (skipped.length <= 3) {
    return skipped.map((s) => `${s.shotName}：${s.reason}`).join("\n");
  }
  const reasons = [...new Set(skipped.map((s) => s.reason))];
  return `${skipped.length} 个分镜未入队：${reasons.join("、")}`;
}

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
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(
    null
  );
  const [highlightNonce, setHighlightNonce] = useState(0);
  const [storyboardOpen, setStoryboardOpen] = useState(false);
  const [stitchOpen, setStitchOpen] = useState(false);
  const queue = useQueue();

  const activeEpisodeId = params.episodeId ?? lastEpisodeId;

  useEffect(() => {
    if (params.episodeId) {
      setLastEpisodeId(params.episodeId);
      localStorage.setItem(ACTIVE_EPISODE_KEY, params.episodeId);
    }
  }, [params.episodeId]);

  useEffect(() => {
    setSelectedNodeId(null);
    setHighlightedNodeId(null);
    setStoryboardOpen(false);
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

  const generationsQuery = useQuery({
    queryKey: ["generations", activeEpisodeId],
    queryFn: () => api.generations.list(activeEpisodeId!),
    enabled: Boolean(activeEpisodeId),
  });
  const generationsByShotId = useMemo(() => {
    const map = new Map<string, GenerationView[]>();
    for (const g of generationsQuery.data ?? []) {
      map.set(g.shotId, [...(map.get(g.shotId) ?? []), g]);
    }
    return map;
  }, [generationsQuery.data]);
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

  const storyboard = useEpisodeStoryboard({
    project: activeProject,
    episode: activeEpisode,
    nodes: canvas.nodes,
    edges: canvas.edges,
    shotsById,
    queryClient,
    replaceCanvas: canvas.replaceCanvas,
    onUpdateShot: handleUpdateShot,
  });

  const canvasCharacterIds = useMemo(
    () =>
      Array.from(
        new Set(
          canvas.nodes
            .filter((n) => n.type === "character")
            .map((n) => n.data.characterId)
        )
      ),
    [canvas.nodes]
  );

  const existingCanvasShotCount = useMemo(
    () => canvas.nodes.filter((n) => n.type === "shot").length,
    [canvas.nodes]
  );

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

  const handleCreateProject = async (data: {
    name: string;
    stylePrefix?: string;
    styleSuffix?: string;
  }) => {
    const created = await api.projects.create(data);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    const firstEp = created.episodes?.[0];
    if (firstEp) {
      setLastEpisodeId(firstEp.id);
      localStorage.setItem(ACTIVE_EPISODE_KEY, firstEp.id);
      navigate(`/projects/${created.id}/episodes/${firstEp.id}`);
    } else {
      navigate(`/projects/${created.id}`);
    }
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

  const handleCreateCharacter = async (data: {
    name: string;
    description?: string;
    outfit?: string;
  }) => {
    const created = await api.characters.create(data);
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
    data: { hint?: string }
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
    label: string,
    kind: CharacterImageKind
  ) => {
    await api.characters.uploadImage(characterId, file, label, kind);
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

  const saveStatusRef = useRef(canvas.saveStatus);
  saveStatusRef.current = canvas.saveStatus;

  const queueRef = useRef(queue);
  queueRef.current = queue;

  const handleEnqueue = useCallback(
    async (input: { shotIds?: string[]; episodeId?: string }) => {
      // Enqueue reads the saved canvas (connections), so let pending saves land first.
      for (let i = 0; i < 50 && saveStatusRef.current !== "saved"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      try {
        const res = await api.queue.enqueue(input);
        const sessStatus = queueRef.current?.session?.status;
        const queuedHint =
          sessStatus === "ready" || sessStatus === "rendering"
            ? "正在当前 Session 上自动渲染"
            : sessStatus === "creating"
              ? "Session 就绪后将自动开始渲染"
              : "请先在底部点击「创建 Session」申请 GPU";
        const skippedText = summarizeSkipped(res.skipped);
        if (res.queued.length > 0) {
          toast.add({
            type: "success",
            title: `已加入队列 ${res.queued.length} 个分镜`,
            description: [queuedHint, skippedText].filter(Boolean).join("\n"),
          });
        } else {
          toast.add({
            type: "warning",
            title: "没有可加入队列的分镜",
            description: skippedText || undefined,
          });
        }
        void queryClient.invalidateQueries({ queryKey: ["queue"] });
        void queryClient.invalidateQueries({ queryKey: ["generations"] });
      } catch (err) {
        toast.add({
          type: "error",
          title: "入队失败",
          description: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [queryClient]
  );

  const canvasContextValue = useMemo(
    () => ({
      charactersById,
      shotsById,
      updateNodeData: canvas.updateNodeData,
      generationsByShotId,
      queue,
      enqueueShots: (shotIds: string[]) => void handleEnqueue({ shotIds }),
      highlightedNodeId,
    }),
    [
      charactersById,
      shotsById,
      canvas.updateNodeData,
      generationsByShotId,
      queue,
      handleEnqueue,
      highlightedNodeId,
    ]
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
          {activeTab === "characters" ? (
            <CharacterWorkspace
              characters={characters}
              selectedCharacter={
                params.characterId
                  ? (charactersById.get(params.characterId) ?? null)
                  : null
              }
              deepseekConfigured={healthQuery.data?.deepseekConfigured ?? true}
              onSelectCharacter={handleSelectCharacter}
              onBackToOverview={() => {
                setSelectedNodeId(null);
                navigate("/characters");
              }}
              onUpdateCharacter={handleUpdateCharacter}
              onGeneratePrompts={handleGenerateCharacterPrompts}
              onUploadImage={handleUploadCharacterImage}
              onSetDefaultImage={handleSetDefaultCharacterImage}
              onDeleteImage={handleDeleteCharacterImage}
            />
          ) : activeEpisode && activeProject ? (
            storyboardOpen ? (
              <StoryboardPlanner
                project={activeProject}
                episode={activeEpisode}
                characters={characters}
                charactersById={charactersById}
                canvasCharacterIds={canvasCharacterIds}
                existingCanvasShotCount={existingCanvasShotCount}
                deepseekConfigured={healthQuery.data?.deepseekConfigured ?? true}
                onBackToCanvas={() => setStoryboardOpen(false)}
                onGenerateStoryboard={storyboard.generateStoryboard}
                onSaveStoryboard={storyboard.saveStoryboard}
                onUploadShotImage={storyboard.uploadShotImage}
                onBatchUploadImages={storyboard.batchUploadImages}
                onSyncToCanvas={storyboard.syncToCanvas}
                onEnqueueEpisode={() =>
                  void handleEnqueue({ episodeId: activeEpisode.id })
                }
              />
            ) : (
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
                    onSelectNode={(nodeId) => {
                      setSelectedNodeId(nodeId);
                      setHighlightedNodeId(null);
                    }}
                    highlightedNodeId={highlightedNodeId}
                    highlightNonce={highlightNonce}
                    onInspectEpisode={() => {
                      setSelectedNodeId(null);
                      navigate(
                        `/projects/${activeProject.id}/episodes/${activeEpisode.id}`
                      );
                    }}
                    onOpenStoryboard={() => {
                      setSelectedNodeId(null);
                      setStoryboardOpen(true);
                    }}
                    onOpenStitch={() => setStitchOpen(true)}
                    onEnqueueEpisode={() =>
                      void handleEnqueue({ episodeId: activeEpisode.id })
                    }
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
            )
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-muted/20 p-8 text-center">
              <p className="text-sm font-medium">还没有打开的分集画布</p>
              <p className="text-xs text-muted-foreground">
                在左侧「项目」中创建一个项目和分集，即可开始搭建分镜画布。
              </p>
            </div>
          )}
        </main>

        {activeTab !== "characters" && !storyboardOpen && (
          <InspectorPanel
            activeTab={activeTab}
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
            onOpenStoryboard={() => {
              setSelectedNodeId(null);
              setStoryboardOpen(true);
            }}
            onEnqueueShot={(shotId) => void handleEnqueue({ shotIds: [shotId] })}
            onUpdateShot={handleUpdateShot}
            onUpdateCharacter={handleUpdateCharacter}
            onGenerateCharacterPrompts={handleGenerateCharacterPrompts}
            onUploadCharacterImage={handleUploadCharacterImage}
            onSetDefaultCharacterImage={handleSetDefaultCharacterImage}
            onDeleteCharacterImage={handleDeleteCharacterImage}
            onUpdateNodeData={canvas.updateNodeData}
            highlightedNodeId={highlightedNodeId}
            onHighlightNode={(nodeId) => {
              setHighlightedNodeId(nodeId);
              setHighlightNonce((n) => n + 1);
            }}
            onDeleteNode={(nodeId) => {
              canvas.deleteNodeById(nodeId);
              if (selectedNodeId === nodeId) setSelectedNodeId(null);
              if (highlightedNodeId === nodeId) setHighlightedNodeId(null);
            }}
          />
        )}
      </div>

      <QueuePanel
        queue={queue}
        onEnqueueAll={
          activeEpisode
            ? () => void handleEnqueue({ episodeId: activeEpisode.id })
            : undefined
        }
      />

      {activeEpisode && (
        <EpisodeStitchDialog
          open={stitchOpen}
          onOpenChange={setStitchOpen}
          episode={activeEpisode}
          generations={generationsQuery.data ?? []}
          deepseekConfigured={healthQuery.data?.deepseekConfigured ?? true}
          onStitched={() => {
            void queryClient.invalidateQueries({
              queryKey: ["episode", activeEpisode.id],
            });
          }}
        />
      )}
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
