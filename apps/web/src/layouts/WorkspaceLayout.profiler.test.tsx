import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import {
  Profiler,
  act,
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ProfilerOnRenderCallback,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  MemoryRouter,
  Outlet,
  Route,
  Routes,
  useParams,
  useSearchParams,
} from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { QueueSnapshot } from "@storyloom/shared";
import { CanvasProvider } from "@/components/canvas/CanvasContext";
import { ShortcutHelpController } from "@/components/ShortcutHelpDialog";
import { QUEUE_KEY, useQueueSnapshot } from "@/hooks/useQueue";
import {
  bringFloatingPanelToFront,
  resetWorkspacePanelsStore,
  setCreateProjectDialogOpen,
  useCreateProjectDialogOpen,
  useFloatingPanelZ,
} from "@/hooks/useWorkspacePanels";

function makeQueueSnapshot(tick: number): QueueSnapshot {
  return {
    running: tick % 2 === 1,
    syncing: false,
    watch: null,
    phase: tick % 2 === 1 ? "render" : null,
    currentGenerationId: null,
    session: null,
    externalSessions: [],
    run: null,
    tasks: [],
    logs: [],
    balance: 100 - tick,
    ratePerHour: null,
    colabError: null,
    defaultBudget: 50,
    defaultIdleTimeoutMin: 10,
    autoStopWhenDone: true,
  };
}

let domWindow: Window;
let container: HTMLDivElement;
let root: Root;

const prevGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  navigator: globalThis.navigator,
  HTMLElement: globalThis.HTMLElement,
  KeyboardEvent: globalThis.KeyboardEvent,
  Event: globalThis.Event,
  IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>)
    .IS_REACT_ACT_ENVIRONMENT,
};

beforeEach(() => {
  resetWorkspacePanelsStore();
  domWindow = new Window({ url: "http://localhost:5173/projects/p1/episodes/e1/canvas" });
  Object.assign(globalThis, {
    window: domWindow,
    document: domWindow.document,
    navigator: domWindow.navigator,
    HTMLElement: domWindow.HTMLElement,
    KeyboardEvent: domWindow.KeyboardEvent,
    Event: domWindow.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const div = domWindow.document.createElement("div");
  domWindow.document.body.appendChild(div);
  container = div as unknown as HTMLDivElement;
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  domWindow.close();
  Object.assign(globalThis, prevGlobals);
});

describe("Workspace render isolation (React Profiler)", () => {
  it("isolates Sidebar, StoryCanvas, InspectorPanel, and QueuePanel across state updates", async () => {
    const renders = new Map<string, number>();
    const onRender: ProfilerOnRenderCallback = (id) => {
      renders.set(id, (renders.get(id) ?? 0) + 1);
    };
    const countOf = (id: string) => renders.get(id) ?? 0;

    const ProfiledSidebar = memo(function ProfiledSidebar({
      projectId,
    }: {
      projectId: string | undefined;
    }) {
      const [dialogOpen] = useCreateProjectDialogOpen();
      return (
        <Profiler id="Sidebar" onRender={onRender}>
          <aside data-project={projectId} data-dialog={String(dialogOpen)} />
        </Profiler>
      );
    });

    const ProfiledCanvas = memo(function ProfiledCanvas({
      onSelectNode,
    }: {
      onSelectNode: (id: string | null) => void;
    }) {
      return (
        <Profiler id="StoryCanvas" onRender={onRender}>
          <button
            type="button"
            data-testid="select-shot-1"
            onClick={() => onSelectNode("shot_1")}
          >
            canvas
          </button>
        </Profiler>
      );
    });

    const ProfiledInspector = memo(function ProfiledInspector({
      open,
      selectedNodeId,
    }: {
      open: boolean;
      selectedNodeId: string | null;
    }) {
      const zIndex = useFloatingPanelZ("inspector");
      const queue = useQueueSnapshot(open);
      return (
        <Profiler id="InspectorPanel" onRender={onRender}>
          <section
            data-open={String(open)}
            data-node={selectedNodeId ?? ""}
            data-z={zIndex}
            data-logs={queue?.logs.length ?? 0}
          />
        </Profiler>
      );
    });

    const ProfiledQueuePanel = memo(function ProfiledQueuePanel() {
      const zIndex = useFloatingPanelZ("queue");
      const queue = useQueueSnapshot(true);
      return (
        <Profiler id="QueuePanel" onRender={onRender}>
          <footer data-z={zIndex} data-balance={queue?.balance ?? ""} />
        </Profiler>
      );
    });

    const ProfiledShortcutHelp = memo(function ProfiledShortcutHelp() {
      return (
        <Profiler id="ShortcutHelp" onRender={onRender}>
          <ShortcutHelpController />
        </Profiler>
      );
    });

    let selectNodeFromTest: ((id: string | null) => void) | null = null;

    function TestWorkspaceLayout() {
      // Mirrors WorkspaceLayout: does NOT call useSearchParams() or useQueueSnapshot().
      const params = useParams<{ projectId?: string }>();
      return (
        <div>
          <ProfiledSidebar projectId={params.projectId} />
          <Outlet />
          <ProfiledQueuePanel />
          <ProfiledShortcutHelp />
        </div>
      );
    }

    function TestEpisodeStage() {
      const [searchParams, setSearchParams] = useSearchParams();
      const setSearchParamsRef = useRef(setSearchParams);
      setSearchParamsRef.current = setSearchParams;
      const selectedNodeId = searchParams.get("node");
      const [episodeInspectorOpen, setEpisodeInspectorOpen] = useState(false);

      const handleSelectNode = useCallback((nodeId: string | null) => {
        setSearchParamsRef.current(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (nodeId) next.set("node", nodeId);
            else next.delete("node");
            return next;
          },
          { replace: true }
        );
        setEpisodeInspectorOpen(false);
      }, []);
      selectNodeFromTest = handleSelectNode;

      const noop = useCallback(() => {}, []);
      const emptyMaps = useMemo(
        () => ({
          charactersById: new Map(),
          shotsById: new Map(),
          generationsByShotId: new Map(),
          nodes: [],
          edges: [],
          videoDefaults: { width: 1280, height: 720, fps: 24, length: 121 },
        }),
        []
      );

      const canvasContextValue = useMemo(
        () => ({
          ...emptyMaps,
          updateNodeData: noop,
          updateShotPrompt: noop,
          updateShotSubtitle: noop,
          updateShotReview: noop,
          enqueueShots: noop,
          highlightedNodeId: null,
          selectedNodeId,
          reviewFilter: "all" as const,
        }),
        [emptyMaps, noop, selectedNodeId]
      );

      const inspectorOpen = Boolean(selectedNodeId) || episodeInspectorOpen;

      return (
        <>
          <CanvasProvider value={canvasContextValue}>
            <ProfiledCanvas onSelectNode={handleSelectNode} />
          </CanvasProvider>
          <ProfiledInspector
            open={inspectorOpen}
            selectedNodeId={selectedNodeId}
          />
        </>
      );
    }

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      },
    });
    queryClient.setQueryData(QUEUE_KEY, makeQueueSnapshot(0));

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/projects/p1/episodes/e1/canvas"]}>
            <Routes>
              <Route element={<TestWorkspaceLayout />}>
                <Route
                  path="/projects/:projectId/episodes/:episodeId/:view"
                  element={<TestEpisodeStage />}
                />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
      await new Promise((r) => setTimeout(r, 0));
    });

    // Reset baseline after initial mount.
    renders.clear();

    // 1. Queue SSE tick: ONLY QueuePanel should re-render (Inspector is closed).
    await act(async () => {
      queryClient.setQueryData(QUEUE_KEY, makeQueueSnapshot(1));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(countOf("QueuePanel")).toBe(1);
    expect(countOf("Sidebar")).toBe(0);
    expect(countOf("StoryCanvas")).toBe(0);
    expect(countOf("InspectorPanel")).toBe(0);

    renders.clear();

    // 2. Floating panel z-index change: ONLY InspectorPanel + QueuePanel re-render.
    await act(async () => {
      bringFloatingPanelToFront("queue");
    });
    expect(countOf("QueuePanel")).toBe(1);
    expect(countOf("InspectorPanel")).toBe(1);
    expect(countOf("Sidebar")).toBe(0);
    expect(countOf("StoryCanvas")).toBe(0);

    renders.clear();

    // 3. Selecting a canvas node (?node=shot_1): ONLY InspectorPanel re-renders.
    await act(async () => {
      selectNodeFromTest?.("shot_1");
    });
    expect(countOf("InspectorPanel")).toBeGreaterThanOrEqual(1);
    expect(countOf("Sidebar")).toBe(0);
    expect(countOf("StoryCanvas")).toBe(0);
    expect(countOf("QueuePanel")).toBe(0);

    renders.clear();

    // 4. Opening create-project dialog: ONLY Sidebar re-renders.
    await act(async () => {
      setCreateProjectDialogOpen(true);
    });
    expect(countOf("Sidebar")).toBe(1);
    expect(countOf("StoryCanvas")).toBe(0);
    expect(countOf("InspectorPanel")).toBe(0);
    expect(countOf("QueuePanel")).toBe(0);

    renders.clear();

    // 5. Pressing `?` for shortcut help: ONLY ShortcutHelp re-renders.
    await act(async () => {
      domWindow.dispatchEvent(
        new domWindow.KeyboardEvent("keydown", { key: "?", bubbles: true })
      );
    });
    expect(countOf("ShortcutHelp")).toBe(1);
    expect(countOf("Sidebar")).toBe(0);
    expect(countOf("StoryCanvas")).toBe(0);
    expect(countOf("InspectorPanel")).toBe(0);
    expect(countOf("QueuePanel")).toBe(0);

    queryClient.clear();
  });
});
