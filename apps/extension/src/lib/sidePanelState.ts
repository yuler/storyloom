export const SIDE_PANEL_PORT_PREFIX = "storyloom-sidepanel:";
export const SIDE_PANEL_SESSION_KEY = "storyloom_ext_open_tabs_v1";

export function buildSidePanelPath(tabId: number): string {
  return `popup.html?tabId=${tabId}`;
}

export function buildSidePanelPortName(tabId: number): string {
  return `${SIDE_PANEL_PORT_PREFIX}${tabId}`;
}

export function parseSidePanelPortTabId(portName: string): number | null {
  if (!portName.startsWith(SIDE_PANEL_PORT_PREFIX)) return null;
  const raw = portName.slice(SIDE_PANEL_PORT_PREFIX.length);
  if (!/^\d+$/.test(raw)) return null;
  const tabId = Number(raw);
  return Number.isSafeInteger(tabId) && tabId >= 0 ? tabId : null;
}

export function parseBoundTabIdFromSearch(search: string): number | null {
  const params = new URLSearchParams(search);
  const raw = params.get("tabId")?.trim() ?? "";
  if (!/^\d+$/.test(raw)) return null;
  const tabId = Number(raw);
  return Number.isSafeInteger(tabId) && tabId >= 0 ? tabId : null;
}

export interface SidePanelApiLike {
  setPanelBehavior?: (behavior: { openPanelOnActionClick?: boolean }) => Promise<void>;
  setOptions?: (options: {
    tabId?: number;
    path?: string;
    enabled?: boolean;
  }) => Promise<void>;
  open?: (options: { tabId: number }) => Promise<void>;
}

export interface SessionStorageLike {
  get: (key: string) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
}

export interface TabSidePanelControllerDeps {
  sidePanel?: SidePanelApiLike;
  storageSession?: SessionStorageLike;
}

export function createTabSidePanelController(deps: TabSidePanelControllerDeps) {
  const openTabs = new Set<number>();

  function persist(): void {
    if (!deps.storageSession) return;
    void deps.storageSession
      .set({ [SIDE_PANEL_SESSION_KEY]: [...openTabs] })
      .catch(() => {
        // Ignore session storage errors in restricted contexts
      });
  }

  async function init(): Promise<void> {
    if (deps.sidePanel?.setPanelBehavior) {
      await deps.sidePanel
        .setPanelBehavior({ openPanelOnActionClick: false })
        .catch(() => {
          // Ignore if browser version does not support setPanelBehavior
        });
    }

    if (deps.sidePanel?.setOptions) {
      await deps.sidePanel.setOptions({ enabled: false }).catch(() => {
        // Ignore if browser version does not support global setOptions
      });
    }

    if (deps.storageSession) {
      try {
        const stored = await deps.storageSession.get(SIDE_PANEL_SESSION_KEY);
        const ids = stored?.[SIDE_PANEL_SESSION_KEY];
        if (Array.isArray(ids)) {
          for (const id of ids) {
            if (typeof id === "number" && Number.isSafeInteger(id) && id >= 0) {
              openTabs.add(id);
            }
          }
        }
      } catch {
        // Ignore session storage read errors
      }
    }
  }

  function toggleForTab(tabId: number): "opened" | "closed" {
    if (openTabs.has(tabId)) {
      openTabs.delete(tabId);
      persist();
      if (deps.sidePanel?.setOptions) {
        void deps.sidePanel.setOptions({ tabId, enabled: false }).catch(() => {
          // Ignore errors if tab was already closed
        });
      }
      return "closed";
    }

    openTabs.add(tabId);
    persist();

    // Call setOptions and open synchronously without awaiting so Chrome preserves
    // the user gesture from chrome.action.onClicked.
    if (deps.sidePanel?.setOptions) {
      void deps.sidePanel
        .setOptions({
          tabId,
          path: buildSidePanelPath(tabId),
          enabled: true,
        })
        .catch(() => {
          // Ignore; open() below will handle rejection if tab is unavailable
        });
    }

    if (deps.sidePanel?.open) {
      void deps.sidePanel.open({ tabId }).catch(() => {
        openTabs.delete(tabId);
        persist();
      });
    }

    return "opened";
  }

  function handlePortConnect(tabId: number): void {
    openTabs.add(tabId);
    persist();
  }

  function handlePortDisconnect(tabId: number): void {
    if (openTabs.delete(tabId)) {
      persist();
    }
  }

  function handleTabRemoved(tabId: number): void {
    if (openTabs.delete(tabId)) {
      persist();
    }
  }

  function isOpen(tabId: number): boolean {
    return openTabs.has(tabId);
  }

  return {
    init,
    toggleForTab,
    handlePortConnect,
    handlePortDisconnect,
    handleTabRemoved,
    isOpen,
  };
}
