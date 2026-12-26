export interface PanelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const FLOATING_RESIZE_HANDLES: ReadonlyArray<{
  dir: ResizeDir;
  className: string;
}> = [
  { dir: "n", className: "inset-x-2 top-0 h-1.5 cursor-ns-resize" },
  { dir: "s", className: "inset-x-2 bottom-0 h-1.5 cursor-ns-resize" },
  { dir: "w", className: "inset-y-2 left-0 w-1.5 cursor-ew-resize" },
  { dir: "e", className: "inset-y-2 right-0 w-1.5 cursor-ew-resize" },
  { dir: "nw", className: "left-0 top-0 size-2.5 cursor-nwse-resize" },
  { dir: "ne", className: "right-0 top-0 size-2.5 cursor-nesw-resize" },
  { dir: "sw", className: "bottom-0 left-0 size-2.5 cursor-nesw-resize" },
  { dir: "se", className: "bottom-0 right-0 size-2.5 cursor-nwse-resize" },
];

export interface PanelBounds {
  viewportWidth: number;
  viewportHeight: number;
  minWidth: number;
  minHeight: number;
  margin: number;
}

export function clampRect(rect: PanelRect, bounds: PanelBounds): PanelRect {
  const { viewportWidth, viewportHeight, minWidth, minHeight, margin } = bounds;
  const maxWidth = Math.max(minWidth, viewportWidth - margin * 2);
  const maxHeight = Math.max(minHeight, viewportHeight - margin * 2);
  const width = Math.min(Math.max(rect.width, minWidth), maxWidth);
  const height = Math.min(Math.max(rect.height, minHeight), maxHeight);
  const maxX = Math.max(margin, viewportWidth - width - margin);
  const maxY = Math.max(margin, viewportHeight - height - margin);
  const x = Math.min(Math.max(rect.x, margin), maxX);
  const y = Math.min(Math.max(rect.y, margin), maxY);
  return { x, y, width, height };
}

export function getDefaultRightRect(
  bounds: PanelBounds,
  defaultWidth = 320,
  topOffset = 72,
  bottomOffset = 64
): PanelRect {
  const height = Math.max(
    bounds.minHeight,
    bounds.viewportHeight - topOffset - bottomOffset
  );
  return clampRect(
    {
      x: bounds.viewportWidth - defaultWidth - bounds.margin,
      y: topOffset,
      width: defaultWidth,
      height,
    },
    bounds
  );
}

export function dragRect(
  start: PanelRect,
  dx: number,
  dy: number,
  bounds: PanelBounds
): PanelRect {
  return clampRect(
    {
      ...start,
      x: start.x + dx,
      y: start.y + dy,
    },
    bounds
  );
}

export function resizeRect(
  start: PanelRect,
  dir: ResizeDir,
  dx: number,
  dy: number,
  bounds: PanelBounds
): PanelRect {
  const { viewportWidth, viewportHeight, minWidth, minHeight, margin } = bounds;
  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.height;

  if (dir.includes("e")) {
    right = Math.min(
      viewportWidth - margin,
      Math.max(left + minWidth, start.x + start.width + dx)
    );
  }
  if (dir.includes("w")) {
    left = Math.max(margin, Math.min(right - minWidth, start.x + dx));
  }
  if (dir.includes("s")) {
    bottom = Math.min(
      viewportHeight - margin,
      Math.max(top + minHeight, start.y + start.height + dy)
    );
  }
  if (dir.includes("n")) {
    top = Math.max(margin, Math.min(bottom - minHeight, start.y + dy));
  }

  return clampRect(
    {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    },
    bounds
  );
}

export function parseStoredRect(raw: string | null): PanelRect | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PanelRect>;
    if (
      typeof parsed.x === "number" &&
      typeof parsed.y === "number" &&
      typeof parsed.width === "number" &&
      typeof parsed.height === "number" &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y) &&
      Number.isFinite(parsed.width) &&
      Number.isFinite(parsed.height)
    ) {
      return {
        x: parsed.x,
        y: parsed.y,
        width: parsed.width,
        height: parsed.height,
      };
    }
  } catch {
    /* ignore malformed JSON */
  }
  return null;
}
