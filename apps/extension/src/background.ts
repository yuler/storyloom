function enableSidePanelOnActionClick(): void {
  if (!chrome.sidePanel?.setPanelBehavior) return;
  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {
      // Ignore if browser version does not support setPanelBehavior
    });
}

chrome.runtime.onInstalled.addListener(() => {
  enableSidePanelOnActionClick();
});

chrome.runtime.onStartup.addListener(() => {
  enableSidePanelOnActionClick();
});

enableSidePanelOnActionClick();
