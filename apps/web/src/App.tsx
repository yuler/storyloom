import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Character,
  CharacterImageKind,
  CharacterPromptTarget,
  EnqueueFilter,
  GenerationView,
  Project,
  Shot,
  ShotKeyframePrompt,
  ShotMode,
  ShotReviewStatus,
  VideoDefaults,
} from "@storyloom/shared";
import {
  collectStoryboardProjectAssetIds,
  DEFAULT_VIDEO_PARAMS,
  pickProjectAssetImage,
  resolveDefaults,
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
import { Loader2 } from "lucide-react";
import {
  CanvasProvider,
  type CanvasReviewFilter,
} from "@/components/canvas/CanvasContext";
import { CollapsiblePane } from "@/components/CollapsiblePane";
import { StoryCanvas } from "@/components/canvas/StoryCanvas";
import { VIRTUAL_ASSET_PREFIX } from "@/components/canvas/nodes/ProjectAssetNode";
import { CharacterWorkspace } from "@/components/characters/CharacterWorkspace";
import { EpisodeStitchDialog } from "@/components/export/EpisodeStitchDialog";
import { InspectorPanel } from "@/components/inspector/InspectorPanel";
import { PolishWorkspace } from "@/components/polish/PolishWorkspace";
import { ProjectAssetsView } from "@/components/ProjectAssetsView";
import { ProjectSettingsPage } from "@/components/ProjectSettingsPage";
import { ProjectsLobby } from "@/components/ProjectsLobby";
import { QueuePanel } from "@/components/QueuePanel";
import { Sidebar, type SidebarSection } from "@/components/Sidebar";
import {
  SidebarExpandButton,
  SidebarToggleProvider,
} from "@/components/SidebarToggle";
import { StoryboardPlanner } from "@/components/storyboard/StoryboardPlanner";
import { UsageDashboard } from "@/components/usage/UsageDashboard";
import { useEpisodeCanvas } from "@/hooks/useEpisodeCanvas";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import { useEpisodeStoryboard } from "@/hooks/useEpisodeStoryboard";
import { useQueue } from "@/hooks/useQueue";
import { api, type EpisodeDetail } from "@/lib/api";
import { arrangeCanvasNodes } from "@/lib/arrangeCanvas";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import type { SelectionTarget } from "@/types/canvas";

const ACTIVE_EPISODE_KEY = "storyloom:activeEpisodeId";
const ACTIVE_PROJECT_KEY = "storyloom:activeProjectId";

type EpisodeView = "canvas" | "storyboard" | "review";

function episodePath(
  projectId: string,
  episodeId: string,
  view: EpisodeView = "canvas"
): string {
  return `/projects/${projectId}/episodes/${episodeId}/${view}`;
}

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

  const isUsagePage = location.pathname.startsWith("/usage");
  const isLobbyPage = location.pathname === "/projects";
  const isGlobalCharactersPage = location.pathname.startsWith("/characters");
  const isProjectAssetsPage = /^\/projects\/[^/]+\/assets$/.test(
    location.pathname
  );
  const isProjectSettingsPage = /^\/projects\/[^/]+\/settings$/.test(
    location.pathname
  );
  const isProjectCharacterPage = /^\/projects\/[^/]+\/characters\/[^/]+$/.test(
    location.pathname
  );
  const isStoryboardPage =
    /^\/projects\/[^/]+\/episodes\/[^/]+\/storyboard$/.test(location.pathname);
  const isPolishPage =
    /^\/projects\/[^/]+\/episodes\/[^/]+\/(?:review|polish)$/.test(
      location.pathname
    );
  const isBareEpisodePage = /^\/projects\/[^/]+\/episodes\/[^/]+$/.test(
    location.pathname
  );
  const storyboardOpen = isStoryboardPage;
  const polishOpen = isPolishPage;

  const activeSection: SidebarSection = isUsagePage
    ? "usage"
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
  const [createProjectDialogOpen, setCreateProjectDialogOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(
    null
  );
  const [highlightNonce, setHighlightNonce] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistedBool(
    "storyloom:sidebarCollapsed",
    false
  );
  const [episodeInspectorOpen, setEpisodeInspectorOpen] = useState(false);
  const [canvasReviewFilter, setCanvasReviewFilter] =
    useState<CanvasReviewFilter>("all");
  const [topFloatingPanel, setTopFloatingPanel] = useState<"inspector" | "queue">("inspector");
  const [stitchOpen, setStitchOpen] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const queue = useQueue();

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

  useEffect(() => {
    setSelectedNodeId(null);
    setHighlightedNodeId(null);
    setEpisodeInspectorOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (isBareEpisodePage && params.projectId && params.episodeId) {
      navigate(episodePath(params.projectId, params.episodeId, "canvas"), {
        replace: true,
      });
    }
  }, [isBareEpisodePage, params.projectId, params.episodeId, navigate]);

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
    if (!projectsQuery.isFetched) return;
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
    if (
      lastProjectId &&
      !projects.some((p) => p.id === lastProjectId)
    ) {
      setLastProjectId(null);
      localStorage.removeItem(ACTIVE_PROJECT_KEY);
    }

    // Root "/" enters last opened project/episode, or falls back to /projects lobby.
    if (location.pathname === "/") {
      const targetEp =
        allEps.find((ep) => ep.episodeId === lastEpisodeId) ??
        allEps.find((ep) => ep.projectId === lastProjectId) ??
        allEps[0];
      if (targetEp) {
        navigate(
          episodePath(targetEp.projectId, targetEp.episodeId, "canvas"),
          { replace: true }
        );
      } else if (activeProjs[0]) {
        navigate(`/projects/${activeProjs[0].id}/settings`, { replace: true });
      } else {
        navigate("/projects", { replace: true });
      }
      return;
    }

    // Bare "/projects/:projectId" enters its first active episode (or settings if none).
    if (
      params.projectId &&
      location.pathname === `/projects/${params.projectId}`
    ) {
      const proj = projects.find((p) => p.id === params.projectId);
      if (!proj) {
        navigate("/projects", { replace: true });
        return;
      }
      const firstEp = proj.episodes.find((ep) => !ep.archivedAt);
      if (firstEp) {
        navigate(episodePath(proj.id, firstEp.id, "canvas"), {
          replace: true,
        });
      } else {
        navigate(`/projects/${proj.id}/settings`, { replace: true });
      }
    }
  }, [
    projectsQuery.isFetched,
    projects,
    lastEpisodeId,
    lastProjectId,
    location.pathname,
    params.projectId,
    navigate,
  ]);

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
  const activeProject = useMemo(() => {
    if (params.projectId) {
      return projects.find((p) => p.id === params.projectId) ?? null;
    }
    if (activeEpisode?.projectId) {
      return projects.find((p) => p.id === activeEpisode.projectId) ?? null;
    }
    if (lastProjectId) {
      return projects.find((p) => p.id === lastProjectId) ?? null;
    }
    return projects.find((p) => !p.archivedAt) ?? null;
  }, [projects, params.projectId, activeEpisode?.projectId, lastProjectId]);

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
        sortOrder?: number;
        name?: string;
        imagePrompt?: string;
        keyframePrompts?: ShotKeyframePrompt[];
        prompt?: string;
        subtitle?: string;
        mode?: ShotMode;
        modeManual?: boolean;
        seed?: number;
        seedLocked?: boolean;
        continueFromPrev?: boolean;
        length?: number | null;
        reviewStatus?: ShotReviewStatus;
        reviewNote?: string;
        touchReview?: boolean;
      }
    ) => {
      const optimisticPatch = {
        ...patch,
        ...(patch.reviewStatus !== undefined || patch.touchReview
          ? { reviewUpdatedAt: new Date().toISOString() }
          : {}),
      };
      if (activeEpisodeId) {
        queryClient.setQueryData<EpisodeDetail>(
          ["episode", activeEpisodeId],
          (prev) =>
            prev
              ? {
                  ...prev,
                  shots: prev.shots.map((s) =>
                    s.id === shotId ? { ...s, ...optimisticPatch } : s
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

  const handleAcceptShotVersion = useCallback(
    async (shotId: string, generationId: string) => {
      const res = await api.shots.acceptVersion(shotId, {
        generationId,
        discardOthers: true,
      });
      if (activeEpisodeId) {
        void queryClient.invalidateQueries({
          queryKey: ["episode", activeEpisodeId],
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["generations"] });
      return res;
    },
    [activeEpisodeId, queryClient]
  );

  const handleUpdateGeneration = useCallback(
    async (
      generationId: string,
      patch: { note?: string; discarded?: boolean }
    ) => {
      await api.generations.update(generationId, patch);
      void queryClient.invalidateQueries({ queryKey: ["generations"] });
      if (patch.discarded !== undefined && activeEpisodeId) {
        void queryClient.invalidateQueries({
          queryKey: ["episode", activeEpisodeId],
        });
      }
    },
    [activeEpisodeId, queryClient]
  );

  const handlePurgeDiscarded = useCallback(async () => {
    const res = await api.generations.purgeDiscarded(
      activeEpisodeId ? { episodeId: activeEpisodeId } : {}
    );
    void queryClient.invalidateQueries({ queryKey: ["generations"] });
    return res;
  }, [activeEpisodeId, queryClient]);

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
    charactersById,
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

  const handleSelectProject = (projectId: string) => {
    setSelectedNodeId(null);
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
  };

  const handleSelectEpisode = (projectId: string, episodeId: string) => {
    setSelectedNodeId(null);
    setLastProjectId(projectId);
    localStorage.setItem(ACTIVE_PROJECT_KEY, projectId);
    setLastEpisodeId(episodeId);
    localStorage.setItem(ACTIVE_EPISODE_KEY, episodeId);
    navigate(
      episodePath(projectId, episodeId, isStoryboardPage ? "storyboard" : "canvas")
    );
  };

  const handleSelectProjectCharacter = (
    projectId: string,
    characterId: string
  ) => {
    setSelectedNodeId(null);
    navigate(`/projects/${projectId}/characters/${characterId}`);
  };

  const handleSelectGlobalCharacter = (characterId: string) => {
    setSelectedNodeId(null);
    navigate(`/characters/${characterId}`);
  };

  const handleCreateProject = async (data: {
    name: string;
    stylePrefix?: string;
    styleSuffix?: string;
    cast?: Project["cast"];
  }) => {
    const created = await api.projects.create(data);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    const firstEp = created.episodes?.[0];
    setLastProjectId(created.id);
    localStorage.setItem(ACTIVE_PROJECT_KEY, created.id);
    if (firstEp) {
      setLastEpisodeId(firstEp.id);
      localStorage.setItem(ACTIVE_EPISODE_KEY, firstEp.id);
      navigate(episodePath(created.id, firstEp.id, "canvas"));
    } else {
      navigate(`/projects/${created.id}/settings`);
    }
  };

  const handleUpdateProject = (
    id: string,
    patch: {
      name?: string;
      stylePrefix?: string;
      styleSuffix?: string;
      defaults?: VideoDefaults;
      cast?: Project["cast"];
      archived?: boolean;
    }
  ) => {
    void api.projects.update(id, patch).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    });
  };

  const handleArchiveProject = async (projectId: string, archived: boolean) => {
    await api.projects.update(projectId, { archived });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    if (archived && activeProject?.id === projectId) {
      setLastEpisodeId(null);
      localStorage.removeItem(ACTIVE_EPISODE_KEY);
      navigate("/projects", { replace: true });
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    const ok = await confirm({
      title: "删除项目",
      description: `确定要永久删除项目「${target?.name ?? projectId}」及其全部分集、分镜和生成记录吗？此操作不可撤销。`,
      confirmLabel: "确认删除",
    });
    if (!ok) return;
    await api.projects.delete(projectId);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    if (params.projectId === projectId) {
      navigate("/projects", { replace: true });
    }
  };

  const handleExportEpisodeBundle = (
    episodeId: string,
    episodeName: string
  ) => {
    void api.episodes
      .exportBundle(episodeId, episodeName)
      .then(({ filename }) => {
        toast.add({
          type: "success",
          title: `已导出分集包：${filename}`,
        });
      })
      .catch((err) => {
        toast.add({
          type: "error",
          title: "导出分集包失败",
          description: err instanceof Error ? err.message : String(err),
        });
      });
  };

  const handleImportEpisodeBundle = async (projectId: string, file: File) => {
    try {
      const result = await api.episodes.importBundle(projectId, file);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["characters"] }),
      ]);
      const { summary, episode } = result;
      const details: string[] = [
        `${summary.shotsCreated} 个镜头`,
        `${summary.assetsImported} 张图片`,
      ];
      if (summary.charactersCreated.length > 0) {
        details.push(`新建角色：${summary.charactersCreated.join("、")}`);
      }
      if (summary.charactersReused.length > 0) {
        details.push(`复用角色：${summary.charactersReused.join("、")}`);
      }
      toast.add({
        type: "success",
        title: `已导入分集「${summary.episodeName}」`,
        description: details.join(" · "),
      });
      setSelectedNodeId(null);
      setLastEpisodeId(episode.id);
      localStorage.setItem(ACTIVE_EPISODE_KEY, episode.id);
      navigate(episodePath(projectId, episode.id, "canvas"));
    } catch (err) {
      toast.add({
        type: "error",
        title: "导入分集包失败",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleCreateEpisode = async (projectId: string, name: string) => {
    const created = await api.episodes.create(projectId, { name });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    setLastEpisodeId(created.id);
    localStorage.setItem(ACTIVE_EPISODE_KEY, created.id);
    navigate(episodePath(projectId, created.id, "canvas"));
  };

  const handleUpdateEpisode = (
    id: string,
    patch: { name?: string; defaults?: VideoDefaults; archived?: boolean }
  ) => {
    void api.episodes.update(id, patch).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      void queryClient.invalidateQueries({ queryKey: ["episode", id] });
    });
  };

  const handleArchiveEpisode = async (episodeId: string, archived: boolean) => {
    await api.episodes.update(episodeId, { archived });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
      queryClient.invalidateQueries({ queryKey: ["episode", episodeId] }),
    ]);
    if (archived && activeEpisodeId === episodeId) {
      setLastEpisodeId(null);
      localStorage.removeItem(ACTIVE_EPISODE_KEY);
      navigate("/projects", { replace: true });
    }
  };

  const handleDeleteEpisode = async (episodeId: string) => {
    const epName =
      projects.flatMap((p) => p.episodes).find((e) => e.id === episodeId)
        ?.name ?? episodeId;
    const ok = await confirm({
      title: "删除分集",
      description: `确定要永久删除分集「${epName}」及其画布、分镜和生成记录吗？此操作不可撤销。`,
      confirmLabel: "确认删除",
    });
    if (!ok) return;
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

  const upsertCharacterCache = useCallback(
    (updated: Character) => {
      queryClient.setQueryData<Character[]>(["characters"], (prev) =>
        prev ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated]
      );
    },
    [queryClient]
  );

  const handleCreateCharacter = async (data: {
    name: string;
    summary?: string;
    description?: string;
    projectId?: string;
  }) => {
    const created = await api.characters.create(data);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["characters"] }),
      ...(data.projectId
        ? [queryClient.invalidateQueries({ queryKey: ["projects"] })]
        : []),
    ]);
    return created;
  };

  const handleAddProjectCharacters = async (
    projectId: string,
    characterIds: string[]
  ) => {
    if (characterIds.length === 0) return;
    await api.projects.addCast(projectId, {
      members: characterIds.map((characterId) => ({ characterId })),
    });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const handleRemoveProjectCharacter = async (
    projectId: string,
    characterId: string
  ) => {
    await api.projects.removeCast(projectId, characterId);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    toast.add({
      type: "success",
      title: "已从本项目移出角色",
      description: "该角色仍保留在全局角色库中，可随时重新引入。",
    });
    if (isProjectCharacterPage && params.characterId === characterId) {
      handleSelectProject(projectId);
    }
  };

  const handleUpdateCharacter = async (
    id: string,
    patch: {
      name?: string;
      summary?: string;
      description?: string;
      voiceProfile?: string;
    }
  ) => {
    const updated = await api.characters.update(id, patch);
    upsertCharacterCache(updated);
  };

  const handleReorderCharacters = (ids: string[]) => {
    queryClient.setQueryData<Character[]>(["characters"], (prev) => {
      if (!prev) return prev;
      const byId = new Map(prev.map((c) => [c.id, c]));
      const ordered = ids.flatMap((id) => byId.get(id) ?? []);
      return [...ordered, ...prev.filter((c) => !ids.includes(c.id))];
    });
    void api.characters
      .reorder(ids)
      .catch(() => undefined)
      .finally(() =>
        queryClient.invalidateQueries({ queryKey: ["characters"] })
      );
  };

  const handleDeleteCharacter = async (id: string) => {
    const target = charactersById.get(id);
    const ok = await confirm({
      title: "删除角色",
      description: `确定要永久删除角色「${target?.name ?? id}」及其所有形象图吗？此操作不可撤销。`,
      confirmLabel: "确认删除",
    });
    if (!ok) return;
    await api.characters.delete(id);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["characters"] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
    ]);
    if (params.characterId === id) {
      navigate("/characters", { replace: true });
    }
  };

  const handleGenerateCharacterPrompts = async (
    characterId: string,
    data: {
      target: CharacterPromptTarget;
      itemKey?: string;
      label?: string;
      hint?: string;
    }
  ) => {
    const updated = await api.characters.generatePrompts(characterId, data);
    upsertCharacterCache(updated);
    return updated;
  };

  const handleSaveCharacterPrompt = async (
    characterId: string,
    target: CharacterPromptTarget,
    prompt: string
  ) => {
    const updated = await api.characters.savePrompt(characterId, target, prompt);
    upsertCharacterCache(updated);
  };

  const handleSaveCharacterPromptGroup = async (
    characterId: string,
    kind: CharacterPromptTarget,
    items: Array<{ key: string; label: string; prompt: string }>
  ) => {
    const updated = await api.characters.savePromptGroup(
      characterId,
      kind,
      items
    );
    upsertCharacterCache(updated);
  };

  const handleUploadCharacterImage = async (
    characterId: string,
    file: File,
    options: { kind: CharacterImageKind; label?: string }
  ) => {
    const updated = await api.characters.uploadImage(
      characterId,
      file,
      options
    );
    upsertCharacterCache(updated);
  };

  const handleRenameCharacterImage = (
    characterId: string,
    imageId: string,
    label: string
  ) => {
    void api.characters
      .updateImage(characterId, imageId, { label })
      .then(upsertCharacterCache);
  };

  const handleSetDefaultCharacterImage = (
    characterId: string,
    imageId: string
  ) => {
    void api.characters
      .updateImage(characterId, imageId, { isDefault: true })
      .then(upsertCharacterCache);
  };

  const handleDeleteCharacterImage = (characterId: string, imageId: string) => {
    const char = charactersById.get(characterId);
    const img = char?.images.find((i) => i.id === imageId);
    void confirm({
      title: "删除角色图片",
      description: `确定要删除「${char?.name ?? characterId}」的图片「${img?.label ?? imageId}」吗？此操作不可撤销。`,
      confirmLabel: "确认删除",
    }).then((ok) => {
      if (!ok) return;
      void api.characters
        .deleteImage(characterId, imageId)
        .then(upsertCharacterCache);
    });
  };

  const saveStatusRef = useRef(canvas.saveStatus);
  saveStatusRef.current = canvas.saveStatus;

  const queueRef = useRef(queue);
  queueRef.current = queue;

  const handleEnqueue = useCallback(
    async (input: {
      shotIds?: string[];
      episodeId?: string;
      filter?: EnqueueFilter;
      statuses?: ShotReviewStatus[];
      note?: string;
    }) => {
      // Enqueue reads the saved canvas (connections), so let pending saves land first.
      for (
        let i = 0;
        i < 50 &&
        saveStatusRef.current !== "saved" &&
        saveStatusRef.current !== "error";
        i++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (saveStatusRef.current === "error") {
        toast.add({
          type: "error",
          title: "画布尚未保存成功",
          description: "请先点击顶部「重试」保存画布后再加入队列。",
        });
        return;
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

  const videoDefaults = useMemo(() => {
    const resolved = activeProject
      ? resolveDefaults(activeProject, activeEpisode)
      : null;
    return {
      width: resolved?.width ?? DEFAULT_VIDEO_PARAMS.width,
      height: resolved?.height ?? DEFAULT_VIDEO_PARAMS.height,
      fps: resolved?.fps ?? 24,
      length: resolved?.length ?? 0,
    };
  }, [activeProject, activeEpisode]);

  const handleSelectCanvasNode = useCallback((nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    setHighlightedNodeId(null);
    setEpisodeInspectorOpen(false);
    if (nodeId) setTopFloatingPanel("inspector");
  }, []);

  const characterRefsContext = useMemo(
    () => ({
      projectCast: activeProject?.cast ?? null,
      episodeStoryboard: activeEpisode?.storyboard ?? null,
    }),
    [activeProject?.cast, activeEpisode?.storyboard]
  );

  const canvasContextValue = useMemo(
    () => ({
      charactersById,
      shotsById,
      nodes: canvas.nodes,
      edges: canvas.edges,
      updateNodeData: canvas.updateNodeData,
      updateShotPrompt: (shotId: string, prompt: string) =>
        handleUpdateShot(shotId, { prompt }),
      updateShotSubtitle: (shotId: string, subtitle: string) =>
        handleUpdateShot(shotId, { subtitle }),
      updateShotReview: (
        shotId: string,
        patch: {
          reviewStatus?: ShotReviewStatus;
          reviewNote?: string;
          touchReview?: boolean;
        }
      ) => handleUpdateShot(shotId, patch),
      generationsByShotId,
      queue,
      enqueueShots: (shotIds: string[]) => void handleEnqueue({ shotIds }),
      highlightedNodeId,
      selectedNodeId,
      reviewFilter: canvasReviewFilter,
      videoDefaults,
      characterRefsContext,
    }),
    [
      charactersById,
      shotsById,
      canvas.nodes,
      canvas.edges,
      canvas.updateNodeData,
      handleUpdateShot,
      generationsByShotId,
      queue,
      handleEnqueue,
      highlightedNodeId,
      selectedNodeId,
      canvasReviewFilter,
      videoDefaults,
      characterRefsContext,
    ]
  );

  const activeEpisodeSummary = useMemo(
    () =>
      activeEpisodeId && activeProject
        ? (activeProject.episodes.find((ep) => ep.id === activeEpisodeId) ??
          null)
        : null,
    [activeEpisodeId, activeProject]
  );

  const projectAssetsQuery = useQuery({
    queryKey: ["projectAssets", activeProject?.id],
    queryFn: () => api.projectAssets.list(activeProject!.id),
    enabled: Boolean(
      activeProject?.id &&
        activeSection === "episode" &&
        !storyboardOpen &&
        !polishOpen
    ),
  });

  const projectAssetsById = useMemo(
    () => new Map((projectAssetsQuery.data ?? []).map((a) => [a.id, a])),
    [projectAssetsQuery.data]
  );

  const canvasProjectAssets = useMemo(() => {
    const allAssets = projectAssetsQuery.data ?? [];
    if (!activeEpisode || allAssets.length === 0) return [];
    const sbIds = activeEpisode.storyboard
      ? collectStoryboardProjectAssetIds(activeEpisode.storyboard)
      : [];
    const shotIds = activeEpisode.shots.flatMap((s) => s.projectAssetIds ?? []);
    const orderedIds = Array.from(new Set([...sbIds, ...shotIds]));
    const imageMap = activeEpisode.storyboard?.projectAssetImageMap;
    return orderedIds
      .map((id) => projectAssetsById.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .map((asset) => {
        const picked = pickProjectAssetImage(asset, imageMap?.[asset.id]);
        return {
          projectAssetId: asset.id,
          name: asset.name,
          kind: asset.kind,
          summary: asset.description || undefined,
          imageUrl: picked?.assetUrl,
          imageLabel: picked?.label,
        };
      });
  }, [activeEpisode, projectAssetsQuery.data, projectAssetsById]);

  const isSelectedVirtualAsset = Boolean(
    selectedNodeId &&
      selectedNodeId.startsWith(VIRTUAL_ASSET_PREFIX) &&
      canvasProjectAssets.some(
        (a) => `${VIRTUAL_ASSET_PREFIX}${a.projectAssetId}` === selectedNodeId
      )
  );
  const hasSelectedCanvasNode = Boolean(
    (selectedNodeId && canvas.nodes.some((n) => n.id === selectedNodeId)) ||
      isSelectedVirtualAsset
  );
  const inspectorOpen =
    activeSection === "episode" &&
    !storyboardOpen &&
    !polishOpen &&
    (hasSelectedCanvasNode || episodeInspectorOpen);

  useEffect(() => {
    if (!inspectorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      setSelectedNodeId(null);
      setEpisodeInspectorOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectorOpen]);
  const isEpisodeLoading =
    activeSection === "episode" &&
    (projectsQuery.isPending ||
      (Boolean(activeEpisodeId) && episodeQuery.isPending));

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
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
            createProjectDialogOpen={createProjectDialogOpen}
            onCreateProjectDialogOpenChange={setCreateProjectDialogOpen}
            onSelectProject={handleSelectProject}
            onOpenLobby={() => {
              setSelectedNodeId(null);
              navigate("/projects");
            }}
            onSelectEpisode={handleSelectEpisode}
            onSelectProjectCharacter={handleSelectProjectCharacter}
            onOpenProjectAssets={(projectId) => {
              setSelectedNodeId(null);
              navigate(`/projects/${projectId}/assets`);
            }}
            onOpenProjectSettings={(projectId) => {
              setSelectedNodeId(null);
              navigate(`/projects/${projectId}/settings`);
            }}
            onOpenGlobalCharacters={() => {
              setSelectedNodeId(null);
              navigate("/characters");
            }}
            onSelectGlobalCharacter={handleSelectGlobalCharacter}
            onOpenUsage={() => {
              setSelectedNodeId(null);
              navigate("/usage");
            }}
            onCreateProject={handleCreateProject}
            onUpdateEpisode={handleUpdateEpisode}
            onArchiveEpisode={handleArchiveEpisode}
            onCreateEpisode={handleCreateEpisode}
            onExportEpisode={handleExportEpisodeBundle}
            onImportEpisodeBundle={handleImportEpisodeBundle}
            onDeleteEpisode={handleDeleteEpisode}
            onCreateCharacter={async (data) => {
              const created = await handleCreateCharacter(data);
              if (data.projectId) {
                navigate(`/projects/${data.projectId}/characters/${created.id}`);
              } else if (isGlobalCharactersPage) {
                navigate(`/characters/${created.id}`);
              }
              return created;
            }}
            onQuickCreateCharacter={handleCreateCharacter}
            onAddProjectCharacters={handleAddProjectCharacters}
            onRemoveProjectCharacter={handleRemoveProjectCharacter}
            onDeleteCharacter={handleDeleteCharacter}
            onReorderCharacters={handleReorderCharacters}
          />
        </CollapsiblePane>

        <SidebarToggleProvider
          value={{
            collapsed: sidebarCollapsed,
            expand: () => setSidebarCollapsed(false),
          }}
        >
          <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            {isUsagePage ? (
              <UsageDashboard />
            ) : isLobbyPage ? (
              <ProjectsLobby
                projects={projects}
                charactersById={charactersById}
                onOpenProject={handleSelectProject}
                onOpenProjectSettings={(projectId) => {
                  setSelectedNodeId(null);
                  navigate(`/projects/${projectId}/settings`);
                }}
                onCreateProject={() => setCreateProjectDialogOpen(true)}
                onArchiveProject={handleArchiveProject}
                onDeleteProject={handleDeleteProject}
              />
            ) : isProjectAssetsPage && activeProject ? (
              <ProjectAssetsView project={activeProject} variant="page" />
            ) : isProjectSettingsPage && activeProject ? (
              <ProjectSettingsPage
                project={activeProject}
                characters={characters}
                onUpdateProject={handleUpdateProject}
                onArchiveProject={handleArchiveProject}
                onDeleteProject={handleDeleteProject}
              />
            ) : isGlobalCharactersPage || isProjectCharacterPage ? (
              <CharacterWorkspace
                characters={characters}
                selectedCharacter={
                  params.characterId
                    ? (charactersById.get(params.characterId) ?? null)
                    : null
                }
                textModelConfigured={healthQuery.data?.textModelConfigured ?? true}
                backLabel={
                  isProjectCharacterPage && activeProject
                    ? `返回「${activeProject.name}」`
                    : "全部角色"
                }
                onSelectCharacter={(charId) => {
                  if (isProjectCharacterPage && activeProject) {
                    handleSelectProjectCharacter(activeProject.id, charId);
                  } else {
                    handleSelectGlobalCharacter(charId);
                  }
                }}
                onBackToOverview={() => {
                  setSelectedNodeId(null);
                  if (isProjectCharacterPage && activeProject) {
                    handleSelectProject(activeProject.id);
                  } else {
                    navigate("/characters");
                  }
                }}
                onUpdateCharacter={handleUpdateCharacter}
                onGeneratePrompts={handleGenerateCharacterPrompts}
                onSavePrompt={handleSaveCharacterPrompt}
                onSavePromptGroup={handleSaveCharacterPromptGroup}
                onUploadImage={handleUploadCharacterImage}
                onRenameImage={handleRenameCharacterImage}
                onSetDefaultImage={handleSetDefaultCharacterImage}
                onDeleteImage={handleDeleteCharacterImage}
              />
            ) : activeProject && (activeEpisode || (isEpisodeLoading && activeEpisodeId)) ? (
              polishOpen ? (
                activeEpisode ? (
                  <PolishWorkspace
                    project={activeProject}
                    episode={activeEpisode}
                    nodes={canvas.nodes}
                    edges={canvas.edges}
                    charactersById={charactersById}
                    characterRefsContext={characterRefsContext}
                    generationsByShotId={generationsByShotId}
                    queue={queue}
                    textModelConfigured={healthQuery.data?.textModelConfigured ?? true}
                    onOpenCanvas={() => {
                      setSelectedNodeId(null);
                      navigate(
                        episodePath(activeProject.id, activeEpisode.id, "canvas")
                      );
                    }}
                    onJumpToCanvasNode={(nodeId) => {
                      navigate(
                        episodePath(activeProject.id, activeEpisode.id, "canvas")
                      );
                      setTimeout(() => {
                        setSelectedNodeId(nodeId);
                        setHighlightedNodeId(nodeId);
                        setHighlightNonce((n) => n + 1);
                        setTopFloatingPanel("inspector");
                      }, 50);
                    }}
                    onOpenStoryboard={() => {
                      setSelectedNodeId(null);
                      navigate(
                        episodePath(activeProject.id, activeEpisode.id, "storyboard")
                      );
                    }}
                    onInspectEpisode={() => {
                      setSelectedNodeId(null);
                      navigate(
                        episodePath(activeProject.id, activeEpisode.id, "canvas")
                      );
                    }}
                    onOpenStitch={() => setStitchOpen(true)}
                    onUpdateShot={handleUpdateShot}
                    onAcceptShotVersion={handleAcceptShotVersion}
                    onUpdateGeneration={handleUpdateGeneration}
                    onPurgeDiscarded={handlePurgeDiscarded}
                    onSelectActiveVersion={(shotId, generationId) => {
                      const shotNode = canvas.nodes.find(
                        (n) => n.type === "shot" && n.data.shotId === shotId
                      );
                      if (!shotNode) return;
                      const outEdge = canvas.edges.find(
                        (e) => e.source === shotNode.id
                      );
                      const vidNode = outEdge
                        ? canvas.nodes.find(
                            (n) => n.id === outEdge.target && n.type === "video"
                          )
                        : undefined;
                      if (vidNode) {
                        canvas.updateNodeData(vidNode.id, {
                          activeVersionId: generationId,
                        });
                      }
                    }}
                    onEnqueueEpisode={(filter) =>
                      void handleEnqueue({
                        episodeId: activeEpisode.id,
                        filter,
                      })
                    }
                    onEnqueueShot={(shotId) =>
                      void handleEnqueue({ shotIds: [shotId] })
                    }
                  />
                ) : (
                  <div
                    role="status"
                    aria-live="polite"
                    className="relative flex flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center"
                  >
                    <SidebarExpandButton className="absolute left-4 top-4" />
                    <Loader2 className="size-5 animate-spin text-primary" />
                    <span className="text-xs font-medium text-muted-foreground">
                      加载审片中...
                    </span>
                  </div>
                )
              ) : storyboardOpen ? (
                activeEpisode ? (
                  <StoryboardPlanner
                    project={activeProject}
                    episode={activeEpisode}
                    shotPlans={storyboard.shotPlans}
                    characters={characters}
                    charactersById={charactersById}
                    generationsByShotId={generationsByShotId}
                    canvasCharacterIds={canvasCharacterIds}
                    textModelConfigured={healthQuery.data?.textModelConfigured ?? true}
                    onBackToCanvas={() => {
                      setSelectedNodeId(null);
                      navigate(
                        episodePath(activeProject.id, activeEpisode.id, "canvas")
                      );
                    }}
                    onOpenPolish={() => {
                      setSelectedNodeId(null);
                      navigate(
                        episodePath(activeProject.id, activeEpisode.id, "review")
                      );
                    }}
                    onInspectEpisode={() => {
                      setSelectedNodeId(null);
                      navigate(
                        episodePath(activeProject.id, activeEpisode.id, "canvas")
                      );
                    }}
                    onOpenStitch={() => setStitchOpen(true)}
                    onGenerateStoryboard={storyboard.generateStoryboard}
                    onSaveStoryboard={storyboard.saveStoryboard}
                    onUpdateShotPlan={storyboard.updateShotPlan}
                    onAddShot={storyboard.addShot}
                    onDeleteShot={storyboard.deleteShot}
                    onMoveShot={storyboard.moveShot}
                    onUploadShotImage={storyboard.uploadShotImage}
                    onClearShotImage={storyboard.clearShotImage}
                    onBatchUploadImages={storyboard.batchUploadImages}
                    onEnqueueEpisode={(filter) =>
                      void handleEnqueue({
                        episodeId: activeEpisode.id,
                        filter,
                      })
                    }
                    onAddProjectCharacters={handleAddProjectCharacters}
                    onCreateCharacter={handleCreateCharacter}
                  />
                ) : (
                  <div
                    role="status"
                    aria-live="polite"
                    className="relative flex flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center"
                  >
                    <SidebarExpandButton className="absolute left-4 top-4" />
                    <Loader2 className="size-5 animate-spin text-primary" />
                    <span className="text-xs font-medium text-muted-foreground">
                      加载分镜中...
                    </span>
                  </div>
                )
              ) : (
                <ReactFlowProvider key={activeEpisode?.id ?? activeEpisodeId ?? "loading"}>
                  <CanvasProvider value={canvasContextValue}>
                    <StoryCanvas
                      episodeName={
                        activeEpisode?.name ??
                        activeEpisodeSummary?.name ??
                        "加载中..."
                      }
                      projectName={activeProject.name}
                      isLoading={!activeEpisode || episodeQuery.isPending}
                      nodes={canvas.nodes}
                      edges={canvas.edges}
                      shots={activeEpisode?.shots ?? []}
                      generationsByShotId={generationsByShotId}
                      reviewFilter={canvasReviewFilter}
                      onReviewFilterChange={setCanvasReviewFilter}
                      projectAssets={canvasProjectAssets}
                      initialViewport={canvas.initialViewport}
                      saveStatus={canvas.saveStatus}
                      saveError={canvas.saveError}
                      onRetrySave={() => {
                        void canvas.retrySave();
                      }}
                      onNodesChange={canvas.onNodesChange}
                      onEdgesChange={canvas.onEdgesChange}
                      onConnect={canvas.onConnect}
                      onNodesDelete={canvas.onNodesDelete}
                      onEdgesDelete={canvas.onEdgesDelete}
                      onViewportChange={canvas.onViewportChange}
                      onSelectNode={handleSelectCanvasNode}
                      highlightedNodeId={highlightedNodeId}
                      highlightNonce={highlightNonce}
                      onInspectEpisode={() => {
                        setSelectedNodeId(null);
                        setTopFloatingPanel("inspector");
                        setEpisodeInspectorOpen((prev) =>
                          selectedNodeId ? true : !prev
                        );
                      }}
                      onOpenStoryboard={() => {
                        const targetEpId = activeEpisode?.id ?? activeEpisodeId;
                        if (!targetEpId) return;
                        setSelectedNodeId(null);
                        navigate(
                          episodePath(activeProject.id, targetEpId, "storyboard")
                        );
                      }}
                      onOpenPolish={() => {
                        const targetEpId = activeEpisode?.id ?? activeEpisodeId;
                        if (!targetEpId) return;
                        setSelectedNodeId(null);
                        navigate(
                          episodePath(activeProject.id, targetEpId, "review")
                        );
                      }}
                      onOpenStitch={() => setStitchOpen(true)}
                      onEnqueueEpisode={(filter) => {
                        if (!activeEpisode) return;
                        void handleEnqueue({
                          episodeId: activeEpisode.id,
                          filter,
                        });
                      }}
                      onArrangeCanvas={() => {
                        if (!activeEpisode) return;
                        const arranged = arrangeCanvasNodes(
                          canvas.nodes,
                          canvas.edges,
                          activeEpisode.shots,
                          {
                            width: videoDefaults.width,
                            height: videoDefaults.height,
                          }
                        );
                        void canvas.replaceCanvas(arranged, canvas.edges);
                        toast.add({
                          type: "success",
                          title: "已按分镜顺序整理画布",
                        });
                      }}
                      onClearCanvas={async () => {
                        const shotCount = canvas.nodes.filter(
                          (n) => n.type === "shot"
                        ).length;
                        const ok = await confirm({
                          title: "清空画布",
                          description: `将移除画布上全部 ${canvas.nodes.length} 个节点和连线，并删除其中 ${shotCount} 个分镜及其生成记录。此操作不可撤销。`,
                          confirmLabel: "确认清空",
                        });
                        if (!ok) return;
                        setSelectedNodeId(null);
                        await canvas.clearCanvas();
                        toast.add({ type: "success", title: "画布已清空" });
                      }}
                      onDropCharacter={(charId, pos) => {
                        const id = canvas.addCharacterNode(charId, pos);
                        setSelectedNodeId(id);
                      }}
                    />
                  </CanvasProvider>
                </ReactFlowProvider>
              )
            ) : isEpisodeLoading ? (
              <div
                role="status"
                aria-live="polite"
                className="relative flex flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center"
              >
                <SidebarExpandButton className="absolute left-4 top-4" />
                <Loader2 className="size-5 animate-spin text-primary" />
                <span className="text-xs font-medium text-muted-foreground">
                  {storyboardOpen ? "加载分镜中..." : "加载画布中..."}
                </span>
              </div>
            ) : (
              <div className="relative flex flex-1 flex-col items-center justify-center gap-2 bg-muted/20 p-8 text-center">
                <SidebarExpandButton className="absolute left-4 top-4" />
                <p className="text-sm font-medium">还没有打开的分集画布</p>
                <p className="text-xs text-muted-foreground">
                  在左侧「项目」中创建一个项目和分集，即可开始搭建分镜画布。
                </p>
              </div>
            )}

            {activeSection === "episode" && !storyboardOpen && !polishOpen && (
              <InspectorPanel
                open={inspectorOpen}
                zIndex={topFloatingPanel === "inspector" ? 42 : 40}
                onBringToFront={() => setTopFloatingPanel("inspector")}
                activeTab="projects"
                selection={selection}
                projects={projects}
                activeProject={activeProject}
                activeEpisode={activeEpisode}
                charactersById={charactersById}
                projectAssetsById={projectAssetsById}
                shotsById={shotsById}
                generationsByShotId={generationsByShotId}
                queue={queue}
                nodes={canvas.nodes}
                edges={canvas.edges}
                textModelConfigured={healthQuery.data?.textModelConfigured ?? true}
                onUpdateProject={handleUpdateProject}
                onUpdateEpisode={handleUpdateEpisode}
                onOpenStoryboard={() => {
                  if (!activeProject || !activeEpisodeId) return;
                  setSelectedNodeId(null);
                  setEpisodeInspectorOpen(false);
                  navigate(
                    episodePath(activeProject.id, activeEpisodeId, "storyboard")
                  );
                }}
                onInspectEpisode={() => {
                  setSelectedNodeId(null);
                  setTopFloatingPanel("inspector");
                  setEpisodeInspectorOpen(true);
                }}
                onExportEpisode={handleExportEpisodeBundle}
                onEnqueueShot={(shotId) => void handleEnqueue({ shotIds: [shotId] })}
                onUpdateShot={handleUpdateShot}
                onOpenCharacter={(charId) => {
                  if (activeProject) {
                    handleSelectProjectCharacter(activeProject.id, charId);
                  } else {
                    handleSelectGlobalCharacter(charId);
                  }
                }}
                onOpenProjectAssets={
                  activeProject
                    ? () => {
                        setSelectedNodeId(null);
                        navigate(`/projects/${activeProject.id}/assets`);
                      }
                    : undefined
                }
                onUpdateNodeData={canvas.updateNodeData}
                onUpdateGeneration={handleUpdateGeneration}
                onAcceptShotVersion={handleAcceptShotVersion}
                onDeleteGeneration={async (generationId) => {
                  await api.generations.delete(generationId);
                  void queryClient.invalidateQueries({
                    queryKey: ["generations"],
                  });
                  void queryClient.invalidateQueries({ queryKey: ["queue"] });
                }}
                highlightedNodeId={highlightedNodeId}
                onHighlightNode={(nodeId) => {
                  setHighlightedNodeId(nodeId);
                  setHighlightNonce((n) => n + 1);
                }}
                onDeleteNode={(nodeId) => {
                  const target = canvas.nodes.find((n) => n.id === nodeId);
                  const shot =
                    target?.type === "shot"
                      ? shotsById.get(target.data.shotId)
                      : null;
                  const desc =
                    target?.type === "shot"
                      ? `确定要删除分镜「${shot?.name ?? target.data.shotId}」及其生成记录吗？此操作不可撤销。`
                      : "确定要从画布移除该节点吗？";
                  void confirm({
                    title: target?.type === "shot" ? "删除分镜节点" : "移除画布节点",
                    description: desc,
                    confirmLabel: "确认删除",
                  }).then((ok) => {
                    if (!ok) return;
                    canvas.deleteNodeById(nodeId);
                    if (selectedNodeId === nodeId) setSelectedNodeId(null);
                    if (highlightedNodeId === nodeId) setHighlightedNodeId(null);
                  });
                }}
                onClose={() => {
                  setSelectedNodeId(null);
                  setEpisodeInspectorOpen(false);
                }}
              />
            )}
          </main>
        </SidebarToggleProvider>
      </div>

      <QueuePanel
        queue={queue}
        drawerZIndex={topFloatingPanel === "queue" ? 42 : 40}
        onDrawerFocus={() => setTopFloatingPanel("queue")}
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
          projectDefaults={activeProject?.defaults ?? null}
          defaultWidth={videoDefaults.width}
          defaultHeight={videoDefaults.height}
          textModelConfigured={healthQuery.data?.textModelConfigured ?? true}
          onStitched={() => {
            void queryClient.invalidateQueries({
              queryKey: ["episode", activeEpisode.id],
            });
            void queryClient.invalidateQueries({
              queryKey: ["projects"],
            });
          }}
        />
      )}

      {confirmDialog}
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<WorkspaceView />} />
      <Route path="/projects" element={<WorkspaceView />} />
      <Route path="/projects/:projectId" element={<WorkspaceView />} />
      <Route
        path="/projects/:projectId/episodes/:episodeId"
        element={<WorkspaceView />}
      />
      <Route
        path="/projects/:projectId/episodes/:episodeId/canvas"
        element={<WorkspaceView />}
      />
      <Route
        path="/projects/:projectId/episodes/:episodeId/storyboard"
        element={<WorkspaceView />}
      />
      <Route
        path="/projects/:projectId/episodes/:episodeId/review"
        element={<WorkspaceView />}
      />
      <Route
        path="/projects/:projectId/episodes/:episodeId/polish"
        element={<WorkspaceView />}
      />
      <Route
        path="/projects/:projectId/characters/:characterId"
        element={<WorkspaceView />}
      />
      <Route path="/projects/:projectId/assets" element={<WorkspaceView />} />
      <Route path="/projects/:projectId/settings" element={<WorkspaceView />} />
      <Route path="/characters" element={<WorkspaceView />} />
      <Route path="/characters/:characterId" element={<WorkspaceView />} />
      <Route path="/usage" element={<WorkspaceView />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
