import { CHARACTER_SLOT_LABELS, type CharacterSlotRole } from "./mapping.ts";
import type { ExtractedImage, TargetMode } from "./types.ts";

export interface LightboxController {
  open(imageIndex: number): void;
  close(): void;
  sync(): void;
  isOpen(): boolean;
}

export interface LightboxDeps {
  root: HTMLElement;
  counterEl: HTMLElement;
  selectBtn: HTMLButtonElement;
  closeBtn: HTMLButtonElement;
  prevBtn: HTMLButtonElement;
  nextBtn: HTMLButtonElement;
  imgEl: HTMLImageElement;
  assignWrap: HTMLElement;
  assignSelect: HTMLSelectElement;
  roleBadge: HTMLElement;
  getMode: () => TargetMode;
  getImages: () => ExtractedImage[];
  isSelected: (imageIndex: number) => boolean;
  isBusy: () => boolean;
  resolvePreviewUrl: (image: ExtractedImage) => Promise<string>;
  getTargetOptions: () => Array<{ value: string; label: string }>;
  getCurrentTargetValue: (imageIndex: number) => string;
  getCharacterRole: (imageIndex: number) => CharacterSlotRole | undefined;
  onToggleSelect: (imageIndex: number) => void;
  onChangeTarget: (imageIndex: number, value: string) => void;
}

export function createLightboxController(deps: LightboxDeps): LightboxController {
  let currentPos = -1;
  let loadToken = 0;

  function getActiveImage(): ExtractedImage | null {
    const images = deps.getImages();
    if (currentPos < 0 || currentPos >= images.length) return null;
    return images[currentPos] ?? null;
  }

  function renderCurrent(): void {
    const images = deps.getImages();
    const img = getActiveImage();
    if (!img) {
      close();
      return;
    }

    const total = images.length;
    const seq = String(img.index).padStart(2, "0");
    deps.counterEl.textContent = `#${seq} · ${currentPos + 1} / ${total}`;

    const selected = deps.isSelected(img.index);
    deps.selectBtn.dataset.selected = String(selected);
    deps.selectBtn.textContent = selected ? "✓ 已选" : "未选";
    deps.selectBtn.disabled = deps.isBusy();

    deps.prevBtn.disabled = currentPos <= 0;
    deps.nextBtn.disabled = currentPos >= total - 1;

    if (deps.getMode() === "character") {
      deps.assignSelect.hidden = true;
      const role = deps.getCharacterRole(img.index);
      if (role) {
        deps.assignWrap.hidden = false;
        deps.roleBadge.hidden = false;
        deps.roleBadge.textContent = CHARACTER_SLOT_LABELS[role];
        deps.roleBadge.dataset.role = role;
      } else {
        deps.assignWrap.hidden = true;
        deps.roleBadge.hidden = true;
      }
    } else {
      deps.assignWrap.hidden = false;
      deps.assignSelect.hidden = false;
      deps.roleBadge.hidden = true;

      const options = deps.getTargetOptions();
      const currentVal = deps.getCurrentTargetValue(img.index);
      const sameOptions =
        deps.assignSelect.options.length === options.length &&
        options.every((opt, i) => {
          const el = deps.assignSelect.options[i];
          return el?.value === opt.value && el?.textContent === opt.label;
        });
      if (!sameOptions) {
        deps.assignSelect.innerHTML = "";
        for (const opt of options) {
          const el = document.createElement("option");
          el.value = opt.value;
          el.textContent = opt.label;
          deps.assignSelect.appendChild(el);
        }
      }
      if (deps.assignSelect.value !== currentVal) {
        deps.assignSelect.value = currentVal;
      }
      deps.assignSelect.disabled = deps.isBusy() || !selected;
    }

    const token = ++loadToken;
    deps.imgEl.alt = `#${seq}`;
    void deps.resolvePreviewUrl(img).then((src) => {
      if (token === loadToken && !deps.root.hidden) {
        deps.imgEl.src = src;
      }
    });
  }

  function open(imageIndex: number): void {
    const images = deps.getImages();
    const pos = images.findIndex((i) => i.index === imageIndex);
    if (pos === -1) return;
    currentPos = pos;
    deps.root.hidden = false;
    renderCurrent();
  }

  function close(): void {
    currentPos = -1;
    loadToken += 1;
    deps.root.hidden = true;
    deps.imgEl.removeAttribute("src");
  }

  function step(delta: number): void {
    const images = deps.getImages();
    const nextPos = currentPos + delta;
    if (nextPos < 0 || nextPos >= images.length) return;
    currentPos = nextPos;
    renderCurrent();
  }

  deps.closeBtn.addEventListener("click", close);
  deps.prevBtn.addEventListener("click", () => step(-1));
  deps.nextBtn.addEventListener("click", () => step(1));

  deps.selectBtn.addEventListener("click", () => {
    const img = getActiveImage();
    if (!img || deps.isBusy()) return;
    deps.onToggleSelect(img.index);
  });

  deps.assignSelect.addEventListener("change", () => {
    const img = getActiveImage();
    if (!img || deps.isBusy()) return;
    deps.onChangeTarget(img.index, deps.assignSelect.value);
  });

  deps.root.addEventListener("click", (e) => {
    if (e.target === deps.root) {
      close();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (deps.root.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    } else if (e.key === " " && document.activeElement !== deps.assignSelect) {
      const img = getActiveImage();
      if (!img || deps.isBusy()) return;
      e.preventDefault();
      deps.onToggleSelect(img.index);
    }
  });

  return {
    open,
    close,
    sync() {
      if (!deps.root.hidden) {
        renderCurrent();
      }
    },
    isOpen() {
      return !deps.root.hidden;
    },
  };
}
