import { toast } from "@/components/ui/toast";

/** How long a paste undo toast stays open (paused while hovered). */
export const PASTE_UNDO_DELAY_MS = 5000;

const activeByKey = new Map<string, () => void>();

export function formatPasteTitle(
  count = 1,
  kind: "image" | "video" = "image"
): string {
  if (count > 1) {
    return kind === "video"
      ? `已粘贴 ${count} 个视频`
      : `已粘贴 ${count} 张图片`;
  }
  return "已粘贴";
}

/**
 * Show a unified 5-second Undo toast after a paste has already been applied.
 * A newer paste with the same `key` replaces the previous toast for that target,
 * while different targets stack independently.
 */
export function showPasteUndoToast({
  key,
  count = 1,
  kind = "image",
  undo,
}: {
  key: string;
  count?: number;
  kind?: "image" | "video";
  undo: () => void | Promise<void>;
}): void {
  activeByKey.get(key)?.();

  let settled = false;
  let undoing = false;

  const id = toast.add({
    type: "info",
    title: formatPasteTitle(count, kind),
    description: `${Math.round(PASTE_UNDO_DELAY_MS / 1000)} 秒内可撤销`,
    timeout: PASTE_UNDO_DELAY_MS,
    actionProps: {
      children: "撤销",
      onClick: () => {
        if (undoing) return;
        undoing = true;
        toast.close(id);
        void Promise.resolve(undo()).catch((err) => {
          toast.add({
            type: "error",
            title: "撤销粘贴失败",
            description: err instanceof Error ? err.message : String(err),
          });
        });
      },
    },
    onClose: () => {
      if (settled) return;
      settled = true;
      if (activeByKey.get(key) === dismiss) activeByKey.delete(key);
    },
  });

  function dismiss() {
    toast.close(id);
  }
  activeByKey.set(key, dismiss);
}

export function showPasteEmptyToast(kind: "image" | "video" = "image"): void {
  toast.add({
    type: "info",
    title: kind === "video" ? "剪贴板里没有视频" : "剪贴板里没有图片",
  });
}

export function showPasteErrorToast(
  err: unknown,
  fallback = "粘贴失败"
): void {
  const description = err instanceof Error ? err.message : undefined;
  toast.add({
    type: "error",
    title: fallback,
    ...(description && description !== fallback ? { description } : {}),
  });
}

export function showPasteButtonError(
  err: unknown,
  kind: "image" | "video" = "image"
): void {
  const message = err instanceof Error ? err.message : "";
  if (message.startsWith("剪贴板里没有")) {
    showPasteEmptyToast(kind);
    return;
  }
  showPasteErrorToast(
    err,
    kind === "video" ? "粘贴视频失败" : "粘贴图片失败"
  );
}
