import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  clampRect,
  dragRect,
  getDefaultRightRect,
  parseStoredRect,
  resizeRect,
  type PanelBounds,
  type PanelRect,
  type ResizeDir,
} from "@/lib/floatingRect";

interface UseFloatingPanelOptions {
  storageKey: string;
  defaultWidth?: number;
  topOffset?: number;
  bottomOffset?: number;
  minWidth?: number;
  minHeight?: number;
  margin?: number;
}

function readViewport() {
  if (typeof window === "undefined") {
    return { width: 1280, height: 800 };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

function readStoredRect(storageKey: string): PanelRect | null {
  try {
    return parseStoredRect(localStorage.getItem(storageKey));
  } catch {
    return null;
  }
}

function writeStoredRect(storageKey: string, rect: PanelRect | null) {
  try {
    if (rect === null) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(storageKey, JSON.stringify(rect));
    }
  } catch {
    /* ignore quota / private mode */
  }
}

export function useFloatingPanel({
  storageKey,
  defaultWidth = 320,
  topOffset = 72,
  bottomOffset = 64,
  minWidth = 280,
  minHeight = 240,
  margin = 12,
}: UseFloatingPanelOptions) {
  const [viewport, setViewport] = useState(readViewport);
  const [customRect, setCustomRect] = useState<PanelRect | null>(() =>
    readStoredRect(storageKey)
  );
  const [interacting, setInteracting] = useState(false);

  const bounds: PanelBounds = {
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    minWidth,
    minHeight,
    margin,
  };

  const rect = customRect
    ? clampRect(customRect, bounds)
    : getDefaultRightRect(bounds, defaultWidth, topOffset, bottomOffset);

  const rectRef = useRef(rect);
  rectRef.current = rect;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  useEffect(() => {
    const onResize = () => setViewport(readViewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const startInteraction = useCallback(
    (
      e: ReactPointerEvent<HTMLElement>,
      computeNext: (
        start: PanelRect,
        dx: number,
        dy: number,
        currentBounds: PanelBounds
      ) => PanelRect
    ) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const target = e.currentTarget;
      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      const startRect = rectRef.current;
      let latestRect = startRect;
      let moved = false;

      try {
        target.setPointerCapture(pointerId);
      } catch {
        /* ignore if synthetic event */
      }
      setInteracting(true);

      const onPointerMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        moved = true;
        latestRect = computeNext(startRect, dx, dy, boundsRef.current);
        setCustomRect(latestRect);
      };

      const finish = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        try {
          if (target.hasPointerCapture(pointerId)) {
            target.releasePointerCapture(pointerId);
          }
        } catch {
          /* ignore */
        }
        setInteracting(false);
        if (moved) {
          writeStoredRect(storageKey, latestRect);
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    [storageKey]
  );

  const onDragPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("button, a, input, select, textarea, [data-no-drag]")) {
        return;
      }
      startInteraction(e, dragRect);
    },
    [startInteraction]
  );

  const getResizePointerDown = useCallback(
    (dir: ResizeDir) => (e: ReactPointerEvent<HTMLElement>) => {
      e.stopPropagation();
      startInteraction(e, (start, dx, dy, currentBounds) =>
        resizeRect(start, dir, dx, dy, currentBounds)
      );
    },
    [startInteraction]
  );

  const reset = useCallback(() => {
    setCustomRect(null);
    writeStoredRect(storageKey, null);
  }, [storageKey]);

  return {
    rect,
    interacting,
    onDragPointerDown,
    getResizePointerDown,
    reset,
  };
}
