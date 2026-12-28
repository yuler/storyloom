import type {
  StoryboardCharacterRef,
  StoryboardGeminiImageSlot,
} from "@storyloom/shared";

export interface CharacterSheetEntry {
  index: number;
  name: string;
  imageUrl: string;
  assetId: string;
  imageLabel?: string;
}

export function slotsToSheetEntries(
  slots: readonly StoryboardGeminiImageSlot[]
): CharacterSheetEntry[] {
  const entries: CharacterSheetEntry[] = [];
  for (const slot of slots) {
    if (!slot.image.assetUrl) continue;
    const name =
      slot.role === "project_asset"
        ? `${slot.roleLabel} · ${slot.projectAssetName}`
        : `${slot.characterName} · ${slot.roleLabel}`;
    entries.push({
      index: slot.imageIndex,
      name,
      imageUrl: slot.image.assetUrl,
      assetId: slot.image.assetId,
      imageLabel: slot.roleLabel,
    });
  }
  return entries;
}

export function refsToSheetEntries(
  refs: readonly StoryboardCharacterRef[]
): CharacterSheetEntry[] {
  return slotsToSheetEntries(refs.flatMap((r) => r.slots));
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`加载图片失败：${url}`));
    img.src = url;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("生成 PNG 图片失败"));
      }
    }, "image/png");
  });
}

async function writePngBlobToClipboard(
  blob: Blob | Promise<Blob>,
  text?: string
): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("当前浏览器环境不支持写入图片到剪贴板");
  }
  const items: Record<string, Blob | Promise<Blob>> = { "image/png": blob };
  if (text !== undefined) {
    items["text/plain"] = new Blob([text], { type: "text/plain" });
  }
  await navigator.clipboard.write([new ClipboardItem(items)]);
}

async function renderSingleImagePngBlob(imageUrl: string): Promise<Blob> {
  const img = await loadImage(imageUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建 Canvas 绘图上下文");
  ctx.drawImage(img, 0, 0);
  return canvasToPngBlob(canvas);
}

/**
 * Copy a single image URL to the browser clipboard as PNG.
 * Passes a Promise<Blob> directly to ClipboardItem so Safari preserves user activation.
 */
export function copySingleImageToClipboard(imageUrl: string): Promise<void> {
  return writePngBlobToClipboard(renderSingleImagePngBlob(imageUrl));
}

async function renderCharacterSheetPngBlob(
  entries: readonly CharacterSheetEntry[]
): Promise<Blob> {
  const loaded = await Promise.all(
    entries.map(async (entry) => ({
      entry,
      img: await loadImage(entry.imageUrl),
    }))
  );

  const count = loaded.length;
  const cols = count === 1 ? 1 : count <= 3 ? count : count === 4 ? 2 : 3;
  const rows = Math.ceil(count / cols);

  const padding = 28;
  const gap = 24;
  const cellWidth = count === 1 ? 760 : 620;
  const headerHeight = 62;
  const imageAreaHeight = count === 1 ? 760 : 620;
  const cellHeight = headerHeight + imageAreaHeight;
  const imageInset = 14;

  const canvas = document.createElement("canvas");
  canvas.width = padding * 2 + cols * cellWidth + (cols - 1) * gap;
  canvas.height = padding * 2 + rows * cellHeight + (rows - 1) * gap;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建 Canvas 绘图上下文");

  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  loaded.forEach(({ entry, img }, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padding + col * (cellWidth + gap);
    const y = padding + row * (cellHeight + gap);

    // Card background + border
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, cellWidth, cellHeight);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, cellWidth, cellHeight);

    // Header bar
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(x, y, cellWidth, headerHeight);

    ctx.fillStyle = "#ffffff";
    ctx.font =
      '600 26px system-ui, -apple-system, "Noto Sans CJK SC", "PingFang SC", sans-serif';
    ctx.textBaseline = "middle";
    const title = `图 ${entry.index}：${entry.name}`;
    ctx.fillText(title, x + 20, y + headerHeight / 2, cellWidth - 40);

    // Image area (contain fit, never crop)
    const boxX = x + imageInset;
    const boxY = y + headerHeight + imageInset;
    const boxW = cellWidth - imageInset * 2;
    const boxH = imageAreaHeight - imageInset * 2;

    const naturalW = img.naturalWidth || img.width || 1;
    const naturalH = img.naturalHeight || img.height || 1;
    const scale = Math.min(boxW / naturalW, boxH / naturalH);
    const drawW = naturalW * scale;
    const drawH = naturalH * scale;
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH) / 2;

    ctx.drawImage(img, drawX, drawY, drawW, drawH);
  });

  return canvasToPngBlob(canvas);
}

/**
 * Stitch ordered character images into a single labeled PNG contact sheet
 * ("图 1：角色名", "图 2：角色名", ...) without cropping, and copy to clipboard.
 * Passes a Promise<Blob> directly to ClipboardItem so Safari preserves user activation.
 */
export function copyCharacterSheetToClipboard(
  entries: readonly CharacterSheetEntry[]
): Promise<void> {
  if (entries.length === 0) {
    return Promise.reject(new Error("当前没有可复制的角色图片"));
  }
  return writePngBlobToClipboard(renderCharacterSheetPngBlob(entries));
}

/**
 * Stitch ordered character images into a single PNG contact sheet and write
 * both `image/png` and `text/plain` into the clipboard simultaneously.
 */
export function copyCharacterSheetWithTextToClipboard(
  entries: readonly CharacterSheetEntry[],
  text: string
): Promise<void> {
  if (entries.length === 0) {
    return Promise.reject(new Error("当前没有可复制的角色图片"));
  }
  return writePngBlobToClipboard(renderCharacterSheetPngBlob(entries), text);
}

/**
 * Extract the first image file from a paste event's clipboardData.
 */
export function extractFirstImageFileFromClipboard(
  clipboard: DataTransfer | null
): File | null {
  if (!clipboard) return null;
  for (const item of Array.from(clipboard.items)) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  for (const file of Array.from(clipboard.files)) {
    if (file.type.startsWith("image/")) return file;
  }
  return null;
}
