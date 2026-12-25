import { CANVAS_ONLY_KEY } from "./mapping.ts";
import type {
  CharacterImageKind,
  EpisodeShotOption,
  StoryloomCharacter,
} from "./types.ts";

/**
 * `chrome.storage` is undefined when the loaded manifest lacks the `storage`
 * permission (e.g. an unpacked extension not reloaded after a manifest change).
 * Preferences then silently fail to persist, so the popup resets every time.
 */
export function isExtensionStorageAvailable(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

/** True when the shot list (keys or filled state) differs from what the UI shows. */
export function shotStateChanged(
  current: readonly EpisodeShotOption[],
  fresh: readonly EpisodeShotOption[],
): boolean {
  if (current.length !== fresh.length) return true;
  return current.some((shot, i) => {
    const next = fresh[i]!;
    return shot.key !== next.key || shot.hasImage !== next.hasImage;
  });
}

/** Labels of already-filled shots that the selected images would overwrite, in image order. */
export function findOverwrittenShotLabels(params: {
  orderedSelectedIndices: readonly number[];
  assignments: ReadonlyMap<number, string>;
  shots: readonly EpisodeShotOption[];
}): string[] {
  const shotByKey = new Map(params.shots.map((s) => [s.key, s]));
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const idx of params.orderedSelectedIndices) {
    const key = params.assignments.get(idx);
    if (!key || key === CANVAS_ONLY_KEY || seen.has(key)) continue;
    const shot = shotByKey.get(key);
    if (!shot?.hasImage) continue;
    seen.add(key);
    labels.push(shot.label);
  }
  return labels;
}

export function characterHasAvatar(character: StoryloomCharacter): boolean {
  return (character.images ?? []).some((img) => img.kind === "avatar");
}

const CHARACTER_KIND_LABELS: Record<CharacterImageKind, string> = {
  real: "真实照",
  avatar: "头像",
  portrait: "定妆照",
};

/**
 * Summarizes existing images on `character` that will be overwritten by uploading `kinds`,
 * e.g. ["3 张真实照", "1 张头像", "4 张定妆照"]. Empty array when nothing will be overwritten.
 */
export function findOverwrittenCharacterImageParts(
  character: StoryloomCharacter,
  kinds: readonly CharacterImageKind[],
): string[] {
  const images = character.images ?? [];
  const parts: string[] = [];
  for (const kind of kinds) {
    const count = images.filter((img) => {
      const normalized = img.kind === "outfit" ? "portrait" : img.kind;
      return normalized === kind;
    }).length;
    if (count > 0) {
      parts.push(`${count} 张${CHARACTER_KIND_LABELS[kind]}`);
    }
  }
  return parts;
}

export interface ConfirmBar {
  ask(message: string): Promise<boolean>;
}

/** Inline confirm bar; avoids `window.confirm`, which can close the popup on some platforms. */
export function createConfirmBar(): ConfirmBar {
  const root = document.getElementById("confirm-bar") as HTMLElement;
  const text = document.getElementById("confirm-text") as HTMLElement;
  const okBtn = document.getElementById("confirm-ok-btn") as HTMLButtonElement;
  const cancelBtn = document.getElementById("confirm-cancel-btn") as HTMLButtonElement;

  let pending: ((ok: boolean) => void) | null = null;

  function settle(ok: boolean): void {
    const resolve = pending;
    pending = null;
    root.hidden = true;
    resolve?.(ok);
  }

  okBtn.addEventListener("click", () => settle(true));
  cancelBtn.addEventListener("click", () => settle(false));
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape") settle(false);
  });

  return {
    ask(message) {
      if (pending) settle(false);
      text.textContent = message;
      text.title = message;
      root.hidden = false;
      cancelBtn.focus();
      return new Promise<boolean>((resolve) => {
        pending = resolve;
      });
    },
  };
}
