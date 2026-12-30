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
  blob: Blob | Promise<Blob>
): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("当前浏览器环境不支持写入图片到剪贴板");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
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
