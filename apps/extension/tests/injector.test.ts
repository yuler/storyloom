import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { injectIntoGeminiComposer } from "../src/lib/injector.ts";
import type { InjectComposerFile } from "../src/lib/types.ts";

const SAMPLE_FILE: InjectComposerFile = {
  name: "ref_01.png",
  mimeType: "image/png",
  base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
};

class MockDataTransfer {
  private readonly list: File[] = [];

  readonly items = {
    add: (file: File) => {
      this.list.push(file);
    },
  };

  get files(): FileList {
    const out = Object.assign([...this.list], {
      item: (index: number) => this.list[index] ?? null,
    });
    return out as unknown as FileList;
  }
}

describe("injectIntoGeminiComposer (happy-dom)", () => {
  let win: Window;
  let savedGlobals: Record<string, unknown>;

  beforeEach(() => {
    win = new Window({ url: "https://gemini.google.com/app/test" });
    savedGlobals = {};
    const g = globalThis as Record<string, unknown>;

    const ClipboardEventImpl =
      (win as unknown as Record<string, unknown>).ClipboardEvent ??
      class MockClipboardEvent extends win.Event {
        readonly clipboardData: DataTransfer | null;
        constructor(
          type: string,
          init?: EventInit & { clipboardData?: DataTransfer | null },
        ) {
          super(type, init);
          this.clipboardData = init?.clipboardData ?? null;
        }
      };

    const DragEventImpl =
      (win as unknown as Record<string, unknown>).DragEvent ??
      class MockDragEvent extends win.Event {
        readonly dataTransfer: DataTransfer | null;
        constructor(
          type: string,
          init?: EventInit & { dataTransfer?: DataTransfer | null },
        ) {
          super(type, init);
          this.dataTransfer = init?.dataTransfer ?? null;
        }
      };

    const bindings: Record<string, unknown> = {
      window: win,
      document: win.document,
      Node: win.Node,
      HTMLElement: win.HTMLElement,
      HTMLTextAreaElement: win.HTMLTextAreaElement,
      HTMLInputElement: win.HTMLInputElement,
      Event: win.Event,
      InputEvent: win.InputEvent,
      MutationObserver: win.MutationObserver,
      DataTransfer: MockDataTransfer,
      ClipboardEvent: ClipboardEventImpl,
      DragEvent: DragEventImpl,
    };

    for (const [key, value] of Object.entries(bindings)) {
      savedGlobals[key] = g[key];
      g[key] = value;
    }
  });

  afterEach(async () => {
    const g = globalThis as Record<string, unknown>;
    for (const [key, value] of Object.entries(savedGlobals)) {
      if (value === undefined) {
        delete g[key];
      } else {
        g[key] = value;
      }
    }
    await win.happyDOM.close();
  });

  test("succeeds via paste when a thumbnail preview node appears in the composer", async () => {
    win.document.body.innerHTML = `
      <div class="input-area-container">
        <input type="file" accept="image/*" />
        <div class="ql-editor ql-blank" contenteditable="true"></div>
      </div>
    `;

    const composer = win.document.querySelector(".input-area-container")!;
    const editor = win.document.querySelector(".ql-editor") as unknown as HTMLElement;
    const fileInput = win.document.querySelector("input[type='file']")!;

    let pasteFired = false;
    let fileInputChanged = false;
    let dropFired = false;

    editor.addEventListener("paste", () => {
      pasteFired = true;
      const preview = win.document.createElement("uploader-file-preview");
      composer.appendChild(preview);
    });
    fileInput.addEventListener("change", () => {
      fileInputChanged = true;
    });
    composer.addEventListener("drop", () => {
      dropFired = true;
    });

    const res = await injectIntoGeminiComposer(
      win.document as unknown as Document,
      {
        prompt: "Line 1\nLine 2",
        files: [SAMPLE_FILE],
        pasteVerifyTimeoutMs: 50,
      },
    );

    expect(res).toEqual({ ok: true, textInjected: true, filesAttached: 1 });
    expect(pasteFired).toBe(true);
    expect(fileInputChanged).toBe(false);
    expect(dropFired).toBe(false);
    expect(editor.classList.contains("ql-blank")).toBe(false);
    expect(editor.textContent).toContain("Line 1");
    expect(editor.textContent).toContain("Line 2");
  });

  test("falls back to input[type='file'] when paste does not produce a preview thumbnail", async () => {
    win.document.body.innerHTML = `
      <div class="input-area-container">
        <input type="file" accept="image/*" />
        <div class="ql-editor" contenteditable="true"></div>
      </div>
    `;

    const composer = win.document.querySelector(".input-area-container")!;
    const fileInput = win.document.querySelector(
      "input[type='file']",
    ) as unknown as HTMLInputElement;

    let fileInputChanged = false;
    let dropFired = false;
    fileInput.addEventListener("change", () => {
      fileInputChanged = true;
    });
    composer.addEventListener("drop", () => {
      dropFired = true;
    });

    const res = await injectIntoGeminiComposer(
      win.document as unknown as Document,
      {
        prompt: "Fallback to file input",
        files: [SAMPLE_FILE],
        pasteVerifyTimeoutMs: 15,
      },
    );

    expect(res).toEqual({ ok: true, textInjected: true, filesAttached: 1 });
    expect(fileInputChanged).toBe(true);
    expect(fileInput.files?.length).toBe(1);
    expect(fileInput.files?.[0]?.name).toBe("ref_01.png");
    expect(dropFired).toBe(false);
  });

  test("falls back to drag-and-drop when paste produces no preview and no file input exists", async () => {
    win.document.body.innerHTML = `
      <div class="input-area-container">
        <div class="ql-editor" contenteditable="true"></div>
      </div>
    `;

    const composer = win.document.querySelector(".input-area-container")!;
    const events: string[] = [];
    for (const type of ["dragenter", "dragover", "drop"]) {
      composer.addEventListener(type, () => {
        events.push(type);
      });
    }

    const res = await injectIntoGeminiComposer(
      win.document as unknown as Document,
      {
        prompt: "Fallback to drop",
        files: [SAMPLE_FILE],
        pasteVerifyTimeoutMs: 15,
      },
    );

    expect(res).toEqual({ ok: true, textInjected: true, filesAttached: 1 });
    expect(events).toEqual(["dragenter", "dragover", "drop"]);
  });

  test("injects prompt text into textarea and dispatches input/change events", async () => {
    win.document.body.innerHTML = `
      <div class="input-area-container">
        <textarea aria-label="Enter a prompt here"></textarea>
      </div>
    `;

    const textarea = win.document.querySelector(
      "textarea",
    ) as unknown as HTMLTextAreaElement;
    const fired: string[] = [];
    textarea.addEventListener("input", () => fired.push("input"));
    textarea.addEventListener("change", () => fired.push("change"));

    const res = await injectIntoGeminiComposer(
      win.document as unknown as Document,
      {
        prompt: "A cinematic wide shot",
        files: [],
      },
    );

    expect(res).toEqual({ ok: true, textInjected: true, filesAttached: 0 });
    expect(textarea.value).toBe("A cinematic wide shot");
    expect(fired).toEqual(["input", "change"]);
  });
});
