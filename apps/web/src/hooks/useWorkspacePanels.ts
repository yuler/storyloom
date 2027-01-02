import { useCallback, useSyncExternalStore } from "react";

export type FloatingPanelId = "inspector" | "queue";

let topFloatingPanel: FloatingPanelId = "inspector";
const panelListeners = new Set<() => void>();

export function bringFloatingPanelToFront(panel: FloatingPanelId): void {
  if (topFloatingPanel === panel) return;
  topFloatingPanel = panel;
  for (const listener of panelListeners) listener();
}

export function useFloatingPanelZ(panel: FloatingPanelId): number {
  const top = useSyncExternalStore(
    (cb) => {
      panelListeners.add(cb);
      return () => {
        panelListeners.delete(cb);
      };
    },
    () => topFloatingPanel
  );
  return top === panel ? 42 : 40;
}

let enqueueAllHandler: (() => void) | undefined;
const enqueueListeners = new Set<() => void>();

export function registerEnqueueAllHandler(handler: (() => void) | null): void {
  const next = handler ?? undefined;
  if (enqueueAllHandler === next) return;
  enqueueAllHandler = next;
  for (const listener of enqueueListeners) listener();
}

export function useEnqueueAllHandler(): (() => void) | undefined {
  return useSyncExternalStore(
    (cb) => {
      enqueueListeners.add(cb);
      return () => {
        enqueueListeners.delete(cb);
      };
    },
    () => enqueueAllHandler
  );
}

let createProjectDialogOpen = false;
const createProjectListeners = new Set<() => void>();

export function setCreateProjectDialogOpen(open: boolean): void {
  if (createProjectDialogOpen === open) return;
  createProjectDialogOpen = open;
  for (const listener of createProjectListeners) listener();
}

export function useCreateProjectDialogOpen(): [
  boolean,
  (open: boolean) => void,
] {
  const open = useSyncExternalStore(
    (cb) => {
      createProjectListeners.add(cb);
      return () => {
        createProjectListeners.delete(cb);
      };
    },
    () => createProjectDialogOpen
  );
  const setOpen = useCallback((next: boolean) => {
    setCreateProjectDialogOpen(next);
  }, []);
  return [open, setOpen];
}

/** Imperative triggers for Sidebar create dialogs (Episode / Character). */
const createEpisodeListeners = new Set<() => void>();
export function subscribeCreateEpisodeRequest(cb: () => void): () => void {
  createEpisodeListeners.add(cb);
  return () => {
    createEpisodeListeners.delete(cb);
  };
}
export function requestOpenCreateEpisodeDialog(): void {
  for (const cb of createEpisodeListeners) cb();
}

const createCharacterListeners = new Set<() => void>();
export function subscribeCreateCharacterRequest(cb: () => void): () => void {
  createCharacterListeners.add(cb);
  return () => {
    createCharacterListeners.delete(cb);
  };
}
export function requestOpenCreateCharacterDialog(): void {
  for (const cb of createCharacterListeners) cb();
}

/** Test-only reset for isolated unit/profiler tests. */
export function resetWorkspacePanelsStore(): void {
  topFloatingPanel = "inspector";
  enqueueAllHandler = undefined;
  createProjectDialogOpen = false;
}
