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

function attachFilesViaPaste(editor: HTMLElement, files: readonly File[]): boolean {
  if (typeof DataTransfer === "undefined" || typeof ClipboardEvent === "undefined") {
    return false;
  }
  try {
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
    return dt.files.length === files.length;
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
export function injectIntoGeminiComposer(
  doc: Document,
  params: {
    prompt: string;
    files: readonly InjectComposerFile[];
  },
): InjectComposerResponse {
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
    const attached =
      attachFilesViaPaste(editor, fileObjects) ||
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
