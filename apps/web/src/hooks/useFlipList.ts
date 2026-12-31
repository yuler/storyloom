import { useCallback, useLayoutEffect, useRef } from "react";

interface ItemSnapshot {
  left: number;
  top: number;
  index: number;
}

const FLIP_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MIN_DURATION_MS = 240;
const MAX_DURATION_MS = 380;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Pure FLIP (First-Last-Invert-Play) shuffle animation for a list or grid.
 * Attach `listRef` to a `relative`-positioned container and `getItemRef(id)`
 * to each keyed child element. Whenever `ids` order or membership changes,
 * items glide smoothly from their previous layout slot to their new slot.
 */
export function useFlipList(ids: readonly string[], layoutKey: string) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const itemElsRef = useRef(new Map<string, HTMLLIElement>());
  const refCallbacksRef = useRef(
    new Map<string, (el: HTMLLIElement | null) => void>()
  );
  const prevRef = useRef(new Map<string, ItemSnapshot>());
  const prevLayoutRef = useRef(layoutKey);
  const animationsRef = useRef(new Map<string, Animation>());
  const idsRef = useRef(ids);
  idsRef.current = ids;

  const getItemRef = useCallback((id: string) => {
    let cb = refCallbacksRef.current.get(id);
    if (!cb) {
      cb = (el: HTMLLIElement | null) => {
        if (el) {
          itemElsRef.current.set(id, el);
        } else {
          itemElsRef.current.delete(id);
          refCallbacksRef.current.delete(id);
          animationsRef.current.get(id)?.cancel();
          animationsRef.current.delete(id);
        }
      };
      refCallbacksRef.current.set(id, cb);
    }
    return cb;
  }, []);

  const snapshot = useCallback((orderedIds: readonly string[]) => {
    const next = new Map<string, ItemSnapshot>();
    orderedIds.forEach((id, index) => {
      const el = itemElsRef.current.get(id);
      if (!el) return;
      next.set(id, { left: el.offsetLeft, top: el.offsetTop, index });
    });
    return next;
  }, []);

  // Cancel any in-flight animations on unmount.
  useLayoutEffect(() => {
    const animations = animationsRef.current;
    return () => {
      animations.forEach((anim) => anim.cancel());
      animations.clear();
    };
  }, []);

  // Refresh stored coordinates when the container width changes (e.g. drawer resize)
  // so subsequent shuffles start from accurate positions without animating the resize.
  useLayoutEffect(() => {
    const listEl = listRef.current;
    if (!listEl || typeof ResizeObserver === "undefined") return;
    let lastWidth = listEl.clientWidth;
    const observer = new ResizeObserver(() => {
      if (listEl.clientWidth === lastWidth) return;
      lastWidth = listEl.clientWidth;
      prevRef.current = snapshot(idsRef.current);
    });
    observer.observe(listEl);
    return () => observer.disconnect();
  }, [snapshot]);

  const orderKey = ids.join("\0");

  useLayoutEffect(() => {
    const current = snapshot(idsRef.current);
    const prev = prevRef.current;
    const layoutChanged = prevLayoutRef.current !== layoutKey;
    prevLayoutRef.current = layoutKey;
    prevRef.current = current;

    if (layoutChanged || prev.size === 0 || prefersReducedMotion()) {
      return;
    }

    current.forEach((curr, id) => {
      const el = itemElsRef.current.get(id);
      if (!el || typeof el.animate !== "function") return;

      const old = prev.get(id);
      if (!old) {
        animationsRef.current.get(id)?.cancel();
        const anim = el.animate(
          [
            { opacity: 0, transform: "scale(0.96)" },
            { opacity: 1, transform: "scale(1)" },
          ],
          { duration: 220, easing: "ease-out" }
        );
        animationsRef.current.set(id, anim);
        anim.onfinish = () => {
          if (animationsRef.current.get(id) === anim) {
            animationsRef.current.delete(id);
          }
        };
        return;
      }

      const dx = old.left - curr.left;
      const dy = old.top - curr.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      const movedEarlier = curr.index < old.index;
      const distance = Math.hypot(dx, dy);
      const duration = Math.min(
        MAX_DURATION_MS,
        Math.max(MIN_DURATION_MS, Math.round(210 + distance * 0.25))
      );

      animationsRef.current.get(id)?.cancel();
      const keyframes: Keyframe[] = movedEarlier
        ? [
            {
              transform: `translate3d(${dx}px, ${dy}px, 0) scale(1.03)`,
              zIndex: 10,
              boxShadow: "0 6px 18px rgba(15, 23, 42, 0.14)",
            },
            {
              transform: "translate3d(0, 0, 0) scale(1)",
              zIndex: 10,
              boxShadow: "0 0 0 rgba(15, 23, 42, 0)",
            },
          ]
        : [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ];

      const anim = el.animate(keyframes, {
        duration,
        easing: FLIP_EASING,
      });
      animationsRef.current.set(id, anim);
      anim.onfinish = () => {
        if (animationsRef.current.get(id) === anim) {
          animationsRef.current.delete(id);
        }
      };
    });
  }, [orderKey, layoutKey, snapshot]);

  return { listRef, getItemRef };
}
