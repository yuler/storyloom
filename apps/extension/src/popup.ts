import { downloadImagesBatch, type DownloadFailure } from "./lib/downloader.ts";
import { buildArchiveFilename, normalizeArchiveFilename } from "./lib/naming.ts";
import type { ScanResult } from "./lib/types.ts";
import { createZipBlob } from "./lib/zip.ts";

const countEl = document.getElementById("image-count") as HTMLElement;
const subtitleEl = document.getElementById("chat-subtitle") as HTMLElement;
const filenameInput = document.getElementById("filename-input") as HTMLInputElement;
const downloadBtn = document.getElementById("download-btn") as HTMLButtonElement;
const refreshBtn = document.getElementById("refresh-btn") as HTMLButtonElement;
const progressWrap = document.getElementById("progress-wrap") as HTMLElement;
const progressBar = document.getElementById("progress-bar") as HTMLElement;
const statusText = document.getElementById("status-text") as HTMLElement;
const failureBox = document.getElementById("failure-box") as HTMLElement;
const failureList = document.getElementById("failure-list") as HTMLElement;
const mainControls = document.getElementById("main-controls") as HTMLElement;
const noticeBox = document.getElementById("notice-box") as HTMLElement;

let activeTabId: number | null = null;
let lastScan: ScanResult | null = null;
let defaultArchiveName = "gemini-images.zip";
let isDownloading = false;

function setStatus(message: string, tone: "normal" | "success" | "error" = "normal"): void {
  statusText.textContent = message;
  statusText.dataset.tone = tone;
}

function showNotice(message: string | null): void {
  if (!message) {
    noticeBox.hidden = true;
    noticeBox.textContent = "";
    return;
  }
  noticeBox.hidden = false;
  noticeBox.textContent = message;
}

function renderFailures(failures: DownloadFailure[]): void {
  failureList.innerHTML = "";
  if (failures.length === 0) {
    failureBox.hidden = true;
    return;
  }
  failureBox.hidden = false;
  for (const item of failures) {
    const li = document.createElement("li");
    const seq = String(item.index).padStart(2, "0");
    li.textContent = `#${seq}: ${item.reason}`;
    failureList.appendChild(li);
  }
}

async function scanTab(tabId: number): Promise<ScanResult> {
  try {
    return (await chrome.tabs.sendMessage(tabId, {
      type: "SCAN_GEMINI_IMAGES",
    })) as ScanResult;
  } catch {
    // Content script may not be injected yet if tab was open before extension install/reload.
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
    return (await chrome.tabs.sendMessage(tabId, {
      type: "SCAN_GEMINI_IMAGES",
    })) as ScanResult;
  }
}

async function runScan(): Promise<void> {
  if (isDownloading) return;

  renderFailures([]);
  progressWrap.hidden = true;
  progressBar.style.width = "0%";
  setStatus("正在扫描当前对话...");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url ?? "";

  if (!tab?.id || !tabUrl.startsWith("https://gemini.google.com/")) {
    activeTabId = null;
    lastScan = null;
    countEl.textContent = "—";
    subtitleEl.textContent = "未检测到 Gemini 页面";
    mainControls.hidden = true;
    showNotice("请先打开 https://gemini.google.com/ 对话页面，再点击扩展图标。");
    setStatus("");
    return;
  }

  activeTabId = tab.id;
  mainControls.hidden = false;
  showNotice(null);

  try {
    const result = await scanTab(tab.id);
    lastScan = result;
    const count = result.images.length;
    countEl.textContent = String(count);
    subtitleEl.textContent = result.chatTitle || result.chatId || "Gemini 对话";

    defaultArchiveName = buildArchiveFilename({
      chatTitle: result.chatTitle,
      chatId: result.chatId,
    });
    filenameInput.value = defaultArchiveName;
    downloadBtn.disabled = count === 0;

    if (count === 0) {
      setStatus("当前已加载区域未发现模型生成的图片。");
    } else {
      setStatus(`已按返回顺序识别 ${count} 张模型图片，点击下方按钮打包下载。`);
    }
  } catch (err) {
    lastScan = null;
    countEl.textContent = "0";
    downloadBtn.disabled = true;
    setStatus(
      `扫描失败：${err instanceof Error ? err.message : String(err)}`,
      "error",
    );
  }
}

async function handleDownload(): Promise<void> {
  if (isDownloading || !lastScan || !activeTabId || lastScan.images.length === 0) {
    return;
  }

  isDownloading = true;
  downloadBtn.disabled = true;
  refreshBtn.disabled = true;
  filenameInput.disabled = true;
  renderFailures([]);

  const total = lastScan.images.length;
  progressWrap.hidden = false;
  progressBar.style.width = "0%";
  setStatus(`正在下载 0 / ${total}...`);

  try {
    const { entries, failures } = await downloadImagesBatch({
      images: lastScan.images,
      tabId: activeTabId,
      onProgress: ({ completed, failed }) => {
        const pct = Math.round((completed / total) * 100);
        progressBar.style.width = `${pct}%`;
        const failSuffix = failed > 0 ? `（失败 ${failed}）` : "";
        setStatus(`正在下载 ${completed} / ${total}${failSuffix}...`);
      },
    });

    if (entries.length === 0) {
      renderFailures(failures);
      setStatus("所有图片均下载失败，未生成压缩包。", "error");
      return;
    }

    setStatus(`正在打包 ${entries.length} 张图片...`);
    const blob = createZipBlob(entries);
    const filename = normalizeArchiveFilename(filenameInput.value, defaultArchiveName);
    const objectUrl = URL.createObjectURL(blob);

    try {
      await chrome.downloads.download({
        url: objectUrl,
        filename,
        saveAs: false,
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    }

    renderFailures(failures);
    if (failures.length > 0) {
      setStatus(
        `已打包 ${entries.length}/${total} 张图片（跳过 ${failures.length} 张失败项，保留原序号）。`,
        "success",
      );
    } else {
      setStatus(`已完成！共打包 ${entries.length} 张图片 → ${filename}`, "success");
    }
  } catch (err) {
    setStatus(
      `打包失败：${err instanceof Error ? err.message : String(err)}`,
      "error",
    );
  } finally {
    isDownloading = false;
    downloadBtn.disabled = !lastScan || lastScan.images.length === 0;
    refreshBtn.disabled = false;
    filenameInput.disabled = false;
  }
}

downloadBtn.addEventListener("click", () => {
  void handleDownload();
});

refreshBtn.addEventListener("click", () => {
  void runScan();
});

void runScan();
