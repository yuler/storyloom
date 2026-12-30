import { useHotkeys } from "@/hooks/useHotkeys";
import {
  clearPendingChord,
  getPendingChord,
  requestOpenProjectSwitcher,
  requestToggleQueuePanel,
  startPendingChord,
} from "@/hooks/useShortcutStore";
import type { ProjectWithEpisodes } from "@/lib/api";
import type { EpisodeView } from "@/routes/routes";

interface UseGlobalShortcutsArgs {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  activeEpisodeId: string | null;
  onToggleSidebar: () => void;
  onExpandSidebar: () => void;
  onSelectProject: (projectId: string) => void;
  onSelectEpisode: (projectId: string, episodeId: string) => void;
  onSwitchEpisodeView: (
    projectId: string,
    episodeId: string,
    view: EpisodeView
  ) => void;
  onOpenLobby: () => void;
  onOpenGlobalCharacters: () => void;
  onOpenProjectAssets: (projectId: string) => void;
  onOpenProjectSettings: (projectId: string) => void;
  onOpenUsage: () => void;
  onOpenStorage: () => void;
}

const DIGIT_CODES = [
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
] as const;

export function useGlobalShortcuts({
  projects,
  activeProject,
  activeEpisodeId,
  onToggleSidebar,
  onExpandSidebar,
  onSelectProject,
  onSelectEpisode,
  onSwitchEpisodeView,
  onOpenLobby,
  onOpenGlobalCharacters,
  onOpenProjectAssets,
  onOpenProjectSettings,
  onOpenUsage,
  onOpenStorage,
}: UseGlobalShortcutsArgs): void {
  const activeProjects = projects.filter((p) => !p.archivedAt);

  const cycleProject = (delta: -1 | 1) => {
    if (activeProjects.length <= 1) return;
    const idx = activeProject
      ? activeProjects.findIndex((p) => p.id === activeProject.id)
      : -1;
    const nextIdx =
      idx < 0
        ? 0
        : (idx + delta + activeProjects.length) % activeProjects.length;
    const target = activeProjects[nextIdx];
    if (target) onSelectProject(target.id);
  };

  const cycleEpisode = (delta: -1 | 1) => {
    if (!activeProject) return;
    const activeEps = activeProject.episodes.filter((ep) => !ep.archivedAt);
    if (activeEps.length <= 1) return;
    const idx = activeEpisodeId
      ? activeEps.findIndex((ep) => ep.id === activeEpisodeId)
      : -1;
    const nextIdx =
      idx < 0 ? 0 : (idx + delta + activeEps.length) % activeEps.length;
    const target = activeEps[nextIdx];
    if (target) onSelectEpisode(activeProject.id, target.id);
  };

  const switchView = (view: EpisodeView) => {
    if (!activeProject) return;
    const activeEps = activeProject.episodes.filter((ep) => !ep.archivedAt);
    const targetEpId =
      (activeEpisodeId && activeEps.some((ep) => ep.id === activeEpisodeId)
        ? activeEpisodeId
        : activeEps[0]?.id) ?? null;
    if (!targetEpId) return;
    onSwitchEpisodeView(activeProject.id, targetEpId, view);
  };

  useHotkeys(
    [
      // Pending G-chord consumer (must run first so second key never leaks to page shortcuts).
      {
        key: (e) => {
          if (getPendingChord() !== "g") return false;
          if (
            e.key === "Shift" ||
            e.key === "Control" ||
            e.key === "Alt" ||
            e.key === "Meta"
          ) {
            return false;
          }
          return true;
        },
        handler: (e) => {
          clearPendingChord();
          if (e.key === "Escape") {
            e.preventDefault();
            return;
          }
          if (e.metaKey || e.ctrlKey || e.altKey) return;
          const k = e.key.toLowerCase();
          if (k === "p") {
            e.preventDefault();
            onExpandSidebar();
            requestOpenProjectSwitcher();
          } else if (k === "h") {
            e.preventDefault();
            onOpenLobby();
          } else if (k === "c") {
            e.preventDefault();
            onOpenGlobalCharacters();
          } else if (k === "a" && activeProject) {
            e.preventDefault();
            onOpenProjectAssets(activeProject.id);
          } else if (k === "s" && activeProject) {
            e.preventDefault();
            onOpenProjectSettings(activeProject.id);
          } else if (k === "u") {
            e.preventDefault();
            onOpenUsage();
          } else if (k === "d") {
            e.preventDefault();
            onOpenStorage();
          }
        },
      },
      // Start G-chord
      {
        key: "g",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => startPendingChord("g"),
      },
      // Layout toggles (allowed even inside inputs)
      {
        key: "b",
        mod: true,
        shift: false,
        alt: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => onToggleSidebar(),
      },
      {
        key: "j",
        mod: true,
        shift: false,
        alt: false,
        allowInInput: true,
        preventDefault: true,
        handler: () => requestToggleQueuePanel(),
      },
      // Cycle projects with [ / ]
      {
        code: "BracketLeft",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => cycleProject(-1),
      },
      {
        code: "BracketRight",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => cycleProject(1),
      },
      // Jump to 1st..9th project with Ctrl+Shift+1~9
      ...DIGIT_CODES.map((code, index) => ({
        code,
        ctrl: true,
        shift: true,
        alt: false,
        preventDefault: true,
        handler: (e: KeyboardEvent) => {
          if (e.metaKey) return;
          const target = activeProjects[index];
          if (target) onSelectProject(target.id);
        },
      })),
      // Cycle episodes with Alt+[ / Alt+]
      {
        code: "BracketLeft",
        alt: true,
        shift: false,
        preventDefault: true,
        handler: () => cycleEpisode(-1),
      },
      {
        code: "BracketRight",
        alt: true,
        shift: false,
        preventDefault: true,
        handler: () => cycleEpisode(1),
      },
      // Switch episode views with Alt+1 / Alt+2 / Alt+3
      {
        code: "Digit1",
        alt: true,
        shift: false,
        preventDefault: true,
        handler: () => switchView("canvas"),
      },
      {
        code: "Digit2",
        alt: true,
        shift: false,
        preventDefault: true,
        handler: () => switchView("storyboard"),
      },
      {
        code: "Digit3",
        alt: true,
        shift: false,
        preventDefault: true,
        handler: () => switchView("review"),
      },
    ],
    { scope: "global" }
  );
}
