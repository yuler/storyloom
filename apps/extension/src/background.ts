import {
  createTabSidePanelController,
  parseSidePanelPortTabId,
} from "./lib/sidePanelState.ts";

const controller = createTabSidePanelController({
  sidePanel: chrome.sidePanel,
  storageSession: chrome.storage?.session,
});

const activePorts = new Map<number, chrome.runtime.Port>();

chrome.runtime.onInstalled.addListener(() => {
  void controller.init();
});

chrome.runtime.onStartup.addListener(() => {
  void controller.init();
});

chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id !== "number") return;
  controller.toggleForTab(tab.id);
});

chrome.runtime.onConnect.addListener((port) => {
  const tabId = parseSidePanelPortTabId(port.name);
  if (tabId === null) return;

  activePorts.set(tabId, port);
  controller.handlePortConnect(tabId);

  port.onDisconnect.addListener(() => {
    if (activePorts.get(tabId) === port) {
      activePorts.delete(tabId);
      controller.handlePortDisconnect(tabId);
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  activePorts.delete(tabId);
  controller.handleTabRemoved(tabId);
});

void controller.init();
