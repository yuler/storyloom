import { describe, expect, test } from "bun:test";
import {
  buildSidePanelPath,
  buildSidePanelPortName,
  createTabSidePanelController,
  parseBoundTabIdFromSearch,
  parseSidePanelPortTabId,
  SIDE_PANEL_SESSION_KEY,
  type SessionStorageLike,
  type SidePanelApiLike,
} from "../src/lib/sidePanelState.ts";

function createMockEnv(initialSessionTabs?: unknown) {
  const calls: Array<{ method: string; arg: unknown }> = [];
  const store: Record<string, unknown> =
    initialSessionTabs === undefined
      ? {}
      : { [SIDE_PANEL_SESSION_KEY]: initialSessionTabs };

  let rejectNextOpen = false;

  const sidePanel: SidePanelApiLike = {
    async setPanelBehavior(behavior) {
      calls.push({ method: "setPanelBehavior", arg: behavior });
    },
    async setOptions(options) {
      calls.push({ method: "setOptions", arg: options });
    },
    async open(options) {
      calls.push({ method: "open", arg: options });
      if (rejectNextOpen) {
        rejectNextOpen = false;
        throw new Error("sidePanel.open failed");
      }
    },
  };

  const storageSession: SessionStorageLike = {
    async get(key) {
      return { [key]: store[key] };
    },
    async set(items) {
      Object.assign(store, items);
    },
  };

  return {
    calls,
    store,
    sidePanel,
    storageSession,
    setRejectNextOpen: (v: boolean) => {
      rejectNextOpen = v;
    },
  };
}

describe("sidePanelState helpers", () => {
  test("builds and parses side panel path and port name", () => {
    expect(buildSidePanelPath(42)).toBe("popup.html?tabId=42");
    expect(buildSidePanelPortName(42)).toBe("storyloom-sidepanel:42");
    expect(parseSidePanelPortTabId("storyloom-sidepanel:42")).toBe(42);
    expect(parseSidePanelPortTabId("storyloom-sidepanel:0")).toBe(0);
    expect(parseSidePanelPortTabId("storyloom-sidepanel:-1")).toBeNull();
    expect(parseSidePanelPortTabId("storyloom-sidepanel:abc")).toBeNull();
    expect(parseSidePanelPortTabId("other-port:42")).toBeNull();
  });

  test("parses bound tabId from location.search", () => {
    expect(parseBoundTabIdFromSearch("?tabId=108")).toBe(108);
    expect(parseBoundTabIdFromSearch("?foo=1&tabId=7")).toBe(7);
    expect(parseBoundTabIdFromSearch("")).toBeNull();
    expect(parseBoundTabIdFromSearch("?tabId=bad")).toBeNull();
  });
});

describe("createTabSidePanelController", () => {
  test("init disables global panel behavior/options and hydrates valid open tabs", async () => {
    const env = createMockEnv([12, "bad", -3, 34]);
    const ctrl = createTabSidePanelController({
      sidePanel: env.sidePanel,
      storageSession: env.storageSession,
    });

    await ctrl.init();

    expect(env.calls).toEqual([
      { method: "setPanelBehavior", arg: { openPanelOnActionClick: false } },
      { method: "setOptions", arg: { enabled: false } },
    ]);
    expect(ctrl.isOpen(12)).toBe(true);
    expect(ctrl.isOpen(34)).toBe(true);
    expect(ctrl.isOpen(99)).toBe(false);
  });

  test("toggles side panel independently per tab without affecting other tabs", async () => {
    const env = createMockEnv();
    const ctrl = createTabSidePanelController({
      sidePanel: env.sidePanel,
      storageSession: env.storageSession,
    });

    expect(ctrl.toggleForTab(10)).toBe("opened");
    expect(ctrl.isOpen(10)).toBe(true);
    expect(ctrl.isOpen(20)).toBe(false);

    // Calls setOptions + open synchronously in order
    expect(env.calls).toEqual([
      {
        method: "setOptions",
        arg: { tabId: 10, path: "popup.html?tabId=10", enabled: true },
      },
      { method: "open", arg: { tabId: 10 } },
    ]);

    expect(ctrl.toggleForTab(20)).toBe("opened");
    expect(ctrl.isOpen(10)).toBe(true);
    expect(ctrl.isOpen(20)).toBe(true);

    // Closing tab 10 leaves tab 20 open
    expect(ctrl.toggleForTab(10)).toBe("closed");
    expect(ctrl.isOpen(10)).toBe(false);
    expect(ctrl.isOpen(20)).toBe(true);
    expect(env.calls.at(-1)).toEqual({
      method: "setOptions",
      arg: { tabId: 10, enabled: false },
    });

    await Promise.resolve();
    expect(env.store[SIDE_PANEL_SESSION_KEY]).toEqual([20]);
  });

  test("reverts open state if sidePanel.open rejects", async () => {
    const env = createMockEnv();
    env.setRejectNextOpen(true);
    const ctrl = createTabSidePanelController({
      sidePanel: env.sidePanel,
      storageSession: env.storageSession,
    });

    expect(ctrl.toggleForTab(55)).toBe("opened");
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.isOpen(55)).toBe(false);
    expect(env.store[SIDE_PANEL_SESSION_KEY]).toEqual([]);
  });

  test("port disconnect (e.g. closing via X) clears open state so next click reopens", async () => {
    const env = createMockEnv();
    const ctrl = createTabSidePanelController({
      sidePanel: env.sidePanel,
      storageSession: env.storageSession,
    });

    ctrl.toggleForTab(7);
    ctrl.handlePortConnect(7);
    expect(ctrl.isOpen(7)).toBe(true);

    ctrl.handlePortDisconnect(7);
    expect(ctrl.isOpen(7)).toBe(false);

    // Next click should open again, not try to close
    expect(ctrl.toggleForTab(7)).toBe("opened");
    expect(ctrl.isOpen(7)).toBe(true);
  });

  test("handleTabRemoved clears state and updates session storage", async () => {
    const env = createMockEnv([3, 8]);
    const ctrl = createTabSidePanelController({
      sidePanel: env.sidePanel,
      storageSession: env.storageSession,
    });
    await ctrl.init();

    ctrl.handleTabRemoved(3);
    expect(ctrl.isOpen(3)).toBe(false);
    expect(ctrl.isOpen(8)).toBe(true);
    await Promise.resolve();
    expect(env.store[SIDE_PANEL_SESSION_KEY]).toEqual([8]);
  });
});
