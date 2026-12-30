import { useEffect, useRef } from "react";

export type HotkeyScope = "global" | "canvas" | "review" | "dialog";

export interface HotkeyBinding {
  /** Key match (e.g. "Escape", "?", " ", "ArrowLeft") or predicate. */
  key?: string | ((event: KeyboardEvent) => boolean);
  /** Physical KeyboardEvent.code match (e.g. "Digit1", "BracketLeft") for reliable Alt/Shift combos on macOS. */
  code?: string;
  handler: (event: KeyboardEvent) => void;
  /** Default: true. Set false to temporarily disable this binding. */
  enabled?: boolean;
  /** Default: false. When false, ignores events originating inside input/textarea/select/contentEditable. */
  allowInInput?: boolean;
  /** Default: false. When true, calls event.preventDefault() before handler. */
  preventDefault?: boolean;
  /** Require Cmd (Mac) / Ctrl (Win) modifier. */
  mod?: boolean;
  /** Require explicit Ctrl modifier (even on macOS, e.g. Ctrl+Shift+1~9). */
  ctrl?: boolean;
  /** Require Alt / Option modifier. */
  alt?: boolean;
  /** Require Shift modifier. Set false to forbid Shift. */
  shift?: boolean;
  /** When true, requires no Cmd/Ctrl/Alt modifiers (Shift still allowed unless shift === false). */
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

function matchesKey(binding: HotkeyBinding, event: KeyboardEvent): boolean {
  if (binding.mod && !(event.metaKey || event.ctrlKey)) return false;
  if (binding.ctrl !== undefined && event.ctrlKey !== binding.ctrl) {
    return false;
  }
  if (binding.alt !== undefined && event.altKey !== binding.alt) {
    return false;
  }
  if (binding.shift !== undefined && event.shiftKey !== binding.shift) {
    return false;
  }
  if (
    binding.noModifiers &&
    (event.metaKey || event.ctrlKey || event.altKey)
  ) {
    return false;
  }
  // If mod is not requested and no explicit ctrl/meta predicate is used, avoid matching Cmd/Ctrl combos when matching by code.
  if (
    binding.code &&
    !binding.mod &&
    binding.ctrl === undefined &&
    (event.metaKey || event.ctrlKey)
  ) {
    return false;
  }

  if (binding.code) {
    return event.code === binding.code;
  }
  if (typeof binding.key === "function") {
    return binding.key(event);
  }
  if (typeof binding.key === "string") {
    if (binding.key.length === 1 && binding.key !== "?" && binding.key !== " ") {
      return event.key.toLowerCase() === binding.key.toLowerCase();
    }
    return event.key === binding.key;
  }
  return false;
}

/**
 * Unified keyboard shortcut listener with scope-aware dialog, IME, & input guards.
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
      if (event.defaultPrevented || event.isComposing) return;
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
