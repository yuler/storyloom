import { useCallback, useSyncExternalStore } from "react";

const SHOW_KBD_STORAGE_KEY = "storyloom:showKbdHints";

function readPersistedShowKbd(): boolean {
  try {
    const raw = localStorage.getItem(SHOW_KBD_STORAGE_KEY);
    if (raw === null) return true;
    return raw === "1" || raw === "true";
  } catch {
    return true;
  }
}

let showKbdHints = readPersistedShowKbd();
const showKbdListeners = new Set<() => void>();

export function setShowKbdHints(next: boolean): void {
  if (showKbdHints === next) return;
  showKbdHints = next;
  try {
    localStorage.setItem(SHOW_KBD_STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Ignore storage errors (private mode / quota).
  }
  for (const listener of showKbdListeners) listener();
}

export function toggleShowKbdHints(): void {
  setShowKbdHints(!showKbdHints);
}

export function useShowKbdHints(): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      showKbdListeners.add(cb);
      return () => {
        showKbdListeners.delete(cb);
      };
    },
    () => showKbdHints
  );
  const setValue = useCallback((next: boolean) => {
    setShowKbdHints(next);
  }, []);
  return [value, setValue];
}

// Shortcut help dialog open state (keeps WorkspaceLayout from re-rendering).
let shortcutHelpOpen = false;
const helpListeners = new Set<() => void>();

export function getShortcutHelpOpen(): boolean {
  return shortcutHelpOpen;
}

export function setShortcutHelpOpen(open: boolean): void {
  if (shortcutHelpOpen === open) return;
  shortcutHelpOpen = open;
  for (const listener of helpListeners) listener();
}

export function toggleShortcutHelpOpen(): void {
  setShortcutHelpOpen(!shortcutHelpOpen);
}

export function useShortcutHelpOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    (cb) => {
      helpListeners.add(cb);
      return () => {
        helpListeners.delete(cb);
      };
    },
    () => shortcutHelpOpen
  );
  const setOpen = useCallback((next: boolean) => {
    setShortcutHelpOpen(next);
  }, []);
  return [open, setOpen];
}

// Pending G-chord state for the bottom-right mini navigation HUD.
let pendingChord: "g" | null = null;
let chordTimer: ReturnType<typeof setTimeout> | null = null;
const chordListeners = new Set<() => void>();

export function clearPendingChord(): void {
  if (chordTimer) {
    clearTimeout(chordTimer);
    chordTimer = null;
  }
  if (pendingChord === null) return;
  pendingChord = null;
  for (const listener of chordListeners) listener();
}

export function startPendingChord(chord: "g", timeoutMs = 1200): void {
  if (chordTimer) clearTimeout(chordTimer);
  pendingChord = chord;
  for (const listener of chordListeners) listener();
  chordTimer = setTimeout(() => {
    chordTimer = null;
    pendingChord = null;
    for (const listener of chordListeners) listener();
  }, timeoutMs);
}

export function getPendingChord(): "g" | null {
  return pendingChord;
}

export function usePendingChord(): "g" | null {
  return useSyncExternalStore(
    (cb) => {
      chordListeners.add(cb);
      return () => {
        chordListeners.delete(cb);
      };
    },
    () => pendingChord
  );
}

// Imperative action triggers for decoupled panels (ProjectSwitcher, QueuePanel).
const projectSwitcherOpenListeners = new Set<() => void>();
export function subscribeProjectSwitcherOpen(cb: () => void): () => void {
  projectSwitcherOpenListeners.add(cb);
  return () => {
    projectSwitcherOpenListeners.delete(cb);
  };
}
export function requestOpenProjectSwitcher(): void {
  for (const cb of projectSwitcherOpenListeners) cb();
}

const projectSwitcherCloseListeners = new Set<() => void>();
export function subscribeProjectSwitcherClose(cb: () => void): () => void {
  projectSwitcherCloseListeners.add(cb);
  return () => {
    projectSwitcherCloseListeners.delete(cb);
  };
}
export function requestCloseProjectSwitcher(): void {
  for (const cb of projectSwitcherCloseListeners) cb();
}

const queueToggleListeners = new Set<() => void>();
export function subscribeQueueToggle(cb: () => void): () => void {
  queueToggleListeners.add(cb);
  return () => {
    queueToggleListeners.delete(cb);
  };
}
export function requestToggleQueuePanel(): void {
  for (const cb of queueToggleListeners) cb();
}

/** Test-only reset for isolated unit/profiler tests. */
export function resetShortcutStore(): void {
  clearPendingChord();
  shortcutHelpOpen = false;
  showKbdHints = true;
}
