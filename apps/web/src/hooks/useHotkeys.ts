import { useEffect, useRef } from "react";

export type HotkeyScope = "global" | "canvas" | "review" | "dialog";

export interface HotkeyBinding {
  /** Key match (e.g. "Escape", "?", " ", "ArrowLeft") or predicate. */
  key: string | ((event: KeyboardEvent) => boolean);
  handler: (event: KeyboardEvent) => void;
  /** Default: true. Set false to temporarily disable this binding. */
  enabled?: boolean;
  /** Default: false. When false, ignores events originating inside input/textarea/select/contentEditable. */
  allowInInput?: boolean;
  /** Default: false. When true, calls event.preventDefault() before handler. */
  preventDefault?: boolean;
  /** Default: false. Require Cmd/Ctrl modifier. */
  mod?: boolean;
  /** Default: undefined (don't check). When false, requires no Cmd/Ctrl/Alt modifiers. */
  noModifiers?: boolean;
}

export interface UseHotkeysOptions {
  /**
   * Scope controls dialog suppression:
   * - "dialog": always active even when a modal dialog is open.
   * - "global" | "canvas" | "review": automatically paused while any modal dialog is open.
   */
  scope?: HotkeyScope;
  /** Default: true. Disable all bindings in this call. */
  enabled?: boolean;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

export function hasOpenModalDialog(): boolean {
  return Boolean(
    document.querySelector(
      "[role='dialog'], [role='alertdialog'], [data-slot='dialog-content'], [data-slot='alert-dialog-content']"
    )
  );
}

function matchesKey(
  binding: HotkeyBinding,
  event: KeyboardEvent
): boolean {
  if (binding.mod && !(event.metaKey || event.ctrlKey)) return false;
  if (
    binding.noModifiers &&
    (event.metaKey || event.ctrlKey || event.altKey)
  ) {
    return false;
  }
  if (typeof binding.key === "function") {
    return binding.key(event);
  }
  if (binding.key.length === 1 && binding.key !== "?" && binding.key !== " ") {
    return event.key.toLowerCase() === binding.key.toLowerCase();
  }
  return event.key === binding.key;
}

/**
 * Unified keyboard shortcut listener with scope-aware dialog & input guards.
 */
export function useHotkeys(
  bindings: readonly HotkeyBinding[],
  options: UseHotkeysOptions = {}
): void {
  const { scope = "global", enabled = true } = options;
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (scope !== "dialog" && hasOpenModalDialog()) return;

      const editable = isEditableTarget(event.target);
      for (const binding of bindingsRef.current) {
        if (binding.enabled === false) continue;
        if (editable && !binding.allowInInput) continue;
        if (!matchesKey(binding, event)) continue;
        if (binding.preventDefault) {
          event.preventDefault();
        }
        binding.handler(event);
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [scope, enabled]);
}
