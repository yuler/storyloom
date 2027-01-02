import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import {
  getCommandPaletteOpen,
  hasBlockingModalDialog,
  readCommandPaletteContext,
  registerCommandContext,
  resetCommandPaletteStore,
  setCommandPaletteOpen,
  toggleCommandPaletteOpen,
} from "./useCommandPaletteStore";

let domWindow: Window;
const prevDocument = globalThis.document;

beforeEach(() => {
  resetCommandPaletteStore();
  domWindow = new Window({ url: "http://localhost:5173/" });
  globalThis.document = domWindow.document as unknown as Document;
});

afterEach(() => {
  domWindow.close();
  globalThis.document = prevDocument;
  resetCommandPaletteStore();
});

describe("useCommandPaletteStore", () => {
  it("toggles open state cleanly", () => {
    expect(getCommandPaletteOpen()).toBe(false);
    setCommandPaletteOpen(true);
    expect(getCommandPaletteOpen()).toBe(true);
    toggleCommandPaletteOpen();
    expect(getCommandPaletteOpen()).toBe(false);
  });

  it("layers independent context slices without overwriting siblings", () => {
    const unsubEpisode = registerCommandContext("episode", () => ({
      projectId: "p1",
      episodeId: "e1",
      episodeName: "第 1 集",
      view: "canvas",
      scenes: [],
      activeSceneId: null,
      reviewSceneId: null,
      shotCount: 3,
      batchEnqueueOptions: [],
      primaryBatchFilter: "all",
      switchView: () => {},
      selectScene: () => {},
      openStory: () => {},
      openStitch: () => {},
      enqueueBatch: () => {},
    }));

    const unsubCanvas = registerCommandContext("canvas", () => ({
      showMap: false,
      locked: true,
      canUndo: true,
      canRedo: false,
      hasArrange: true,
      arrangeCanvas: () => {},
      fitView: () => {},
      toggleMap: () => {},
      toggleLock: () => {},
      openInspector: () => {},
      undo: () => {},
      redo: () => {},
    }));

    const snap1 = readCommandPaletteContext();
    expect(snap1.episode?.episodeId).toBe("e1");
    expect(snap1.canvas?.canUndo).toBe(true);
    expect(snap1.storyboard).toBeNull();

    unsubCanvas();
    const snap2 = readCommandPaletteContext();
    expect(snap2.episode?.episodeId).toBe("e1");
    expect(snap2.canvas).toBeNull();

    unsubEpisode();
    expect(readCommandPaletteContext().episode).toBeNull();
  });

  it("does not clear a newer registration when an older cleanup runs", () => {
    const unsubOld = registerCommandContext("review", () => ({
      selectedShot: { id: "s1", name: "镜 1", reviewStatus: "unreviewed" },
      setReviewStatus: () => {},
      enqueueCurrentShot: () => {},
    }));
    const unsubNew = registerCommandContext("review", () => ({
      selectedShot: { id: "s2", name: "镜 2", reviewStatus: "ok" },
      setReviewStatus: () => {},
      enqueueCurrentShot: () => {},
    }));

    unsubOld();
    expect(readCommandPaletteContext().review?.selectedShot?.id).toBe("s2");

    unsubNew();
    expect(readCommandPaletteContext().review).toBeNull();
  });

  it("distinguishes blocking business dialogs from CommandPalette and ShortcutHelp", () => {
    expect(hasBlockingModalDialog()).toBe(false);

    const helpEl = document.createElement("div");
    helpEl.setAttribute("role", "dialog");
    helpEl.setAttribute("data-shortcut-help-dialog", "true");
    document.body.appendChild(helpEl);
    expect(hasBlockingModalDialog()).toBe(false);

    const paletteEl = document.createElement("div");
    paletteEl.setAttribute("data-slot", "dialog-content");
    paletteEl.setAttribute("data-command-palette-dialog", "true");
    document.body.appendChild(paletteEl);
    expect(hasBlockingModalDialog()).toBe(false);

    const confirmEl = document.createElement("div");
    confirmEl.setAttribute("role", "alertdialog");
    document.body.appendChild(confirmEl);
    expect(hasBlockingModalDialog()).toBe(true);
  });
});
