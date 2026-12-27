import type { InjectComposerFile, InjectComposerResponse } from "./types.ts";

const EDITOR_SELECTORS = [
  "rich-textarea div.ql-editor[contenteditable='true']",
  "rich-textarea [contenteditable='true']",
  "div.ql-editor[contenteditable='true']",
  "div[role='textbox'][contenteditable='true']",
  "[contenteditable='true'][aria-label]",
  "textarea",
];

const DROP_TARGET_SELECTORS = [
  "input-area-v2",
  "input-area",
  ".input-area-container",
  "rich-textarea",
];

const ATTACHMENT_CONTAINER_SELECTOR = [
  "uploader-file-preview",
  "file-preview",
  "[data-test-id*='file-preview']",
  "[data-test-id*='upload-file']",
  ".file-preview-container",
].join(", ");

const ATTACHMENT_IMAGE_SELECTOR = "img[src^='blob:'], img[src^='data:image/']";

const DEFAULT_PASTE_VERIFY_TIMEOUT_MS = 450;

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildFiles(rawFiles: readonly InjectComposerFile[]): File[] {
  return rawFiles.map((item) => {
    const bytes = base64ToUint8Array(item.base64);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new File([copy], item.name, {
      type: item.mimeType || "image/png",
      lastModified: Date.now(),
    });
  });
}

function findGeminiEditor(doc: Document): HTMLElement | null {
  for (const selector of EDITOR_SELECTORS) {
    const el = doc.querySelector<HTMLElement>(selector);
    if (el && el.offsetParent !== null) {
      return el;
    }
  }
  for (const selector of EDITOR_SELECTORS) {
    const el = doc.querySelector<HTMLElement>(selector);
    if (el) return el;
  }
  return null;
}

function setEditorPromptText(doc: Document, editor: HTMLElement, prompt: string): boolean {
  try {
    editor.focus();
    if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
      editor.value = prompt;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      editor.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    const selection = doc.getSelection?.();
    if (selection) {
      const range = doc.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    let inserted = false;
    try {
      inserted = doc.execCommand("insertText", false, prompt);
    } catch {
      inserted = false;
    }

    const currentText = (editor.textContent ?? "").trim();
    if (!inserted || (prompt.trim() && !currentText.includes(prompt.trim().slice(0, 20)))) {
      editor.textContent = "";
      const lines = prompt.split("\n");
      for (const line of lines) {
        const p = doc.createElement("p");
        if (line) {
          p.textContent = line;
        } else {
          p.appendChild(doc.createElement("br"));
        }
        editor.appendChild(p);
      }
      editor.classList.remove("ql-blank");
      editor.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: prompt,
        }),
      );
    }

    return true;
  } catch {
    return false;
  }
}

function findComposerRoot(doc: Document, editor: HTMLElement): ParentNode {
  for (const selector of DROP_TARGET_SELECTORS) {
    const closest = editor.closest(selector);
    if (closest) return closest;
  }
  for (const selector of DROP_TARGET_SELECTORS) {
    const el = doc.querySelector(selector);
    if (el) return el;
  }
  return editor.closest("form") ?? doc;
}

export function countComposerAttachments(doc: Document, editor: HTMLElement): number {
  const root = findComposerRoot(doc, editor);
  const previewEls = root.querySelectorAll(ATTACHMENT_CONTAINER_SELECTOR);
  if (previewEls.length > 0) return previewEls.length;
  const previewImgs = Array.from(root.querySelectorAll(ATTACHMENT_IMAGE_SELECTOR)).filter(
    (img) => !editor.contains(img),
  );
  return previewImgs.length;
}

function waitForAttachmentIncrease(
  doc: Document,
  editor: HTMLElement,
  beforeCount: number,
  timeoutMs: number,
): Promise<boolean> {
  if (countComposerAttachments(doc, editor) > beforeCount) {
    return Promise.resolve(true);
  }
  if (timeoutMs <= 0) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let observer: MutationObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      observer?.disconnect();
      if (timer !== null) clearTimeout(timer);
      resolve(ok);
    };

    const check = () => {
      if (countComposerAttachments(doc, editor) > beforeCount) {
        finish(true);
      }
    };

    const root = findComposerRoot(doc, editor);
    if (typeof MutationObserver !== "undefined" && root instanceof Node) {
      observer = new MutationObserver(check);
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src"],
      });
    }

    timer = setTimeout(() => {
      finish(countComposerAttachments(doc, editor) > beforeCount);
    }, timeoutMs);
  });
}

async function attachFilesViaPaste(
  doc: Document,
  editor: HTMLElement,
  files: readonly File[],
  verifyTimeoutMs: number,
): Promise<boolean> {
  if (typeof DataTransfer === "undefined" || typeof ClipboardEvent === "undefined") {
    return false;
  }
  try {
    const beforeCount = countComposerAttachments(doc, editor);
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    editor.focus();
    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    editor.dispatchEvent(pasteEvent);
    return await waitForAttachmentIncrease(doc, editor, beforeCount, verifyTimeoutMs);
  } catch {
    return false;
  }
}

function attachFilesViaFileInput(doc: Document, files: readonly File[]): boolean {
  if (typeof DataTransfer === "undefined") return false;
  try {
    const inputs = Array.from(doc.querySelectorAll<HTMLInputElement>("input[type='file']"));
    const target = inputs.find((input) => {
      const accept = (input.accept ?? "").toLowerCase();
      return !accept || accept.includes("image") || accept.includes("*");
    });
    if (!target) return false;
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    target.files = dt.files;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

function attachFilesViaDrop(doc: Document, editor: HTMLElement, files: readonly File[]): boolean {
  if (typeof DataTransfer === "undefined" || typeof DragEvent === "undefined") {
    return false;
  }
  try {
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    let dropTarget: HTMLElement = editor;
    for (const selector of DROP_TARGET_SELECTORS) {
      const candidate = doc.querySelector<HTMLElement>(selector);
      if (candidate) {
        dropTarget = candidate;
        break;
      }
    }
    dropTarget.dispatchEvent(
      new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    dropTarget.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    dropTarget.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Injects prompt text and optional reference image files into Gemini's composer
 * without clicking send, so the user can review/tweak before submitting.
 */
export async function injectIntoGeminiComposer(
  doc: Document,
  params: {
    prompt: string;
    files: readonly InjectComposerFile[];
    pasteVerifyTimeoutMs?: number;
  },
): Promise<InjectComposerResponse> {
  const editor = findGeminiEditor(doc);
  if (!editor) {
    return {
      ok: false,
      textInjected: false,
      filesAttached: 0,
      error: "未找到 Gemini 输入框，请确认当前页面已加载完成。",
    };
  }

  let filesAttached = 0;
  let fileError: string | undefined;

  if (params.files.length > 0) {
    const fileObjects = buildFiles(params.files);
    const verifyTimeoutMs =
      params.pasteVerifyTimeoutMs ?? DEFAULT_PASTE_VERIFY_TIMEOUT_MS;
    const attached =
      (await attachFilesViaPaste(doc, editor, fileObjects, verifyTimeoutMs)) ||
      attachFilesViaFileInput(doc, fileObjects) ||
      attachFilesViaDrop(doc, editor, fileObjects);
    if (attached) {
      filesAttached = fileObjects.length;
    } else {
      fileError = "参考图自动粘贴失败，请手动粘贴或拖入。";
    }
  }

  const textInjected = setEditorPromptText(doc, editor, params.prompt);
  if (!textInjected) {
    return {
      ok: false,
      textInjected: false,
      filesAttached,
      error: "写入提示词失败，已降级复制到剪贴板。",
    };
  }

  return {
    ok: true,
    textInjected: true,
    filesAttached,
    ...(fileError ? { error: fileError } : {}),
  };
}
