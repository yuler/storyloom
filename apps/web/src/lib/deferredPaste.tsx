import { toast } from "@/components/ui/toast";

/** How long a Ctrl+V paste waits before it is applied (paused while hovered). */
export const PASTE_UNDO_DELAY_MS = 5000;

const pendingByKey = new Map<string, () => void>();

/**
 * Defer a paste so a wrong clipboard can be undone. Shows a toast with a
 * preview and a 撤销 button; `commit` runs when the toast closes (timeout or ×)
 * unless undone. A newer paste with the same `key` replaces the pending one.
 */
export function deferPasteWithUndo({
  key,
  title,
  files = [],
  commit,
}: {
  key: string;
  title: string;
  files?: readonly File[];
  commit: () => void | Promise<void>;
}): void {
  pendingByKey.get(key)?.();

  const previewUrls = files
    .filter((f) => f.type.startsWith("image/"))
    .slice(0, 4)
    .map((f) => URL.createObjectURL(f));
  let cancelled = false;
  let settled = false;

  const id = toast.add({
    type: "info",
    title,
    timeout: PASTE_UNDO_DELAY_MS,
    description: (
      <span className="flex flex-col gap-1.5">
        {previewUrls.length > 0 && (
          <span className="flex gap-1">
            {previewUrls.map((url) => (
              <img
                key={url}
                src={url}
                alt=""
                className="h-12 w-auto max-w-20 rounded border object-cover"
              />
            ))}
          </span>
        )}
        <span className="text-xs">
          {Math.round(PASTE_UNDO_DELAY_MS / 1000)} 秒后生效，贴错了可撤销
        </span>
      </span>
    ),
    actionProps: {
      children: "撤销",
      onClick: () => {
        cancelled = true;
        toast.close(id);
      },
    },
    onClose: () => {
      if (settled) return;
      settled = true;
      if (pendingByKey.get(key) === cancel) pendingByKey.delete(key);
      if (!cancelled) void commit();
    },
    onRemove: () => {
      for (const url of previewUrls) URL.revokeObjectURL(url);
    },
  });

  function cancel() {
    cancelled = true;
    toast.close(id);
  }
  pendingByKey.set(key, cancel);
}
