import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandPaletteController } from "./CommandPalette";
import {
  getCommandPaletteOpen,
  resetCommandPaletteStore,
} from "@/hooks/useCommandPaletteStore";
import {
  getShortcutHelpOpen,
  resetShortcutStore,
  setShortcutHelpOpen,
  subscribeProjectSwitcherClose,
} from "@/hooks/useShortcutStore";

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
  ResizeObserver: globalThis.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>)
    .IS_REACT_ACT_ENVIRONMENT,
};

beforeEach(() => {
  resetCommandPaletteStore();
  resetShortcutStore();
  domWindow = new Window({ url: "http://localhost:5173/" });
  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, {
    window: domWindow,
    document: domWindow.document,
    navigator: domWindow.navigator,
    HTMLElement: domWindow.HTMLElement,
    KeyboardEvent: domWindow.KeyboardEvent,
    Event: domWindow.Event,
    ResizeObserver: MockResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // cmdk calls scrollIntoView on selected items.
  (domWindow.HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView =
    () => {};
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
  resetCommandPaletteStore();
  resetShortcutStore();
});

const noop = () => {};

function renderController() {
  act(() => {
    root.render(
      <CommandPaletteController
        projects={[]}
        characters={[]}
        activeProject={null}
        activeEpisodeId={null}
        activeEpisodeView="canvas"
        sidebarCollapsed={false}
        onToggleSidebar={noop}
        onSelectProject={noop}
        onSelectEpisodeInView={noop}
        onSelectProjectCharacter={noop}
        onSelectGlobalCharacter={noop}
        onOpenLobby={noop}
        onOpenProjectAssets={noop}
        onOpenProjectSettings={noop}
        onOpenGlobalCharacters={noop}
        onOpenUsage={noop}
        onOpenStorage={noop}
      />
    );
  });
}

describe("CommandPaletteController hotkey behavior", () => {
  it("toggles on Cmd/Ctrl+K, closes ShortcutHelp and ProjectSwitcher, and ignores when a blocking dialog is open", () => {
    let switcherClosedCount = 0;
    const unsubSwitcher = subscribeProjectSwitcherClose(() => {
      switcherClosedCount += 1;
    });

    renderController();

    setShortcutHelpOpen(true);
    const helpDialog = document.createElement("div");
    helpDialog.setAttribute("role", "dialog");
    helpDialog.setAttribute("data-shortcut-help-dialog", "true");
    document.body.appendChild(helpDialog);

    // Press Cmd+K while ShortcutHelp is open -> closes help, closes switcher, opens palette.
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", metaKey: true, cancelable: true })
      );
    });
    expect(getCommandPaletteOpen()).toBe(true);
    expect(getShortcutHelpOpen()).toBe(false);
    expect(switcherClosedCount).toBe(1);

    // Press Ctrl+K again -> closes palette.
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true })
      );
    });
    expect(getCommandPaletteOpen()).toBe(false);

    // A blocking business dialog prevents opening via Cmd+K.
    const businessModal = document.createElement("div");
    businessModal.setAttribute("role", "dialog");
    document.body.appendChild(businessModal);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", metaKey: true, cancelable: true })
      );
    });
    expect(getCommandPaletteOpen()).toBe(false);

    unsubSwitcher();
  });
});
