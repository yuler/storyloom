import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import {
  captureResponseTurnSnapshot,
  injectIntoGeminiComposer,
  submitGeminiComposer,
  waitForNewGeminiImage,
} from "../src/lib/injector.ts";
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

  test("waitForNewGeminiImage ignores lazy-loaded old turns, prepended virtual turns, attachments, and waits for Stop button to clear", async () => {
    win.document.body.innerHTML = `
      <main id="chat">
        <model-response id="old-turn">
          <img src="https://lh3.googleusercontent.com/old1=s512" width="512" height="512" />
        </model-response>
      </main>
      <button id="stop-btn" data-test-id="stop-button" aria-label="Stop generating"></button>
    `;
    const stopBtn = win.document.getElementById("stop-btn") as unknown as HTMLElement;
    Object.defineProperty(stopBtn, "offsetParent", {
      configurable: true,
      get: () => (stopBtn.hidden ? null : {}),
    });
    stopBtn.hidden = false;

    const doc = win.document as unknown as Document;
    const turnSnapshot = captureResponseTurnSnapshot(doc);
    const waitPromise = waitForNewGeminiImage(
      doc,
      "https://gemini.google.com/app/test",
      ["https://lh3.googleusercontent.com/old1"],
      {
        timeoutMs: 1000,
        settleMs: 10,
        pollMs: 15,
        baselineTurnSnapshot: turnSnapshot,
      },
    );

    const chat = win.document.getElementById("chat")!;
    const oldTurn = win.document.getElementById("old-turn")!;

    // 1. Lazy-loaded old image appears inside pre-existing turn -> must be ignored
    const lazyOldImg = win.document.createElement("img");
    lazyOldImg.setAttribute("src", "https://lh3.googleusercontent.com/lazy_old=s512");
    lazyOldImg.setAttribute("width", "512");
    lazyOldImg.setAttribute("height", "512");
    oldTurn.appendChild(lazyOldImg);

    // 2. Virtualized earlier turn remounted BEFORE oldTurn -> must be ignored
    const prependedTurn = win.document.createElement("model-response");
    prependedTurn.innerHTML = `<img src="https://lh3.googleusercontent.com/virtual_old=s512" width="512" height="512" />`;
    chat.insertBefore(prependedTurn, oldTurn);

    // 3. Uploaded attachment preview outside model-response -> must be ignored
    const preview = win.document.createElement("uploader-file-preview");
    preview.innerHTML = `<img src="blob:https://gemini.google.com/ref-upload" width="512" height="512" />`;
    win.document.body.appendChild(preview);

    // 4. Genuine new response turn appears AFTER oldTurn while Stop button is still visible
    let resolvedEarly = false;
    void waitPromise.then(() => {
      resolvedEarly = true;
    });

    const newTurn = win.document.createElement("model-response");
    newTurn.innerHTML = `<generated-image><img src="https://lh3.googleusercontent.com/fresh_gen=s512" width="512" height="512" /></generated-image>`;
    chat.appendChild(newTurn);

    await new Promise((r) => setTimeout(r, 40));
    expect(resolvedEarly).toBe(false);

    // 5. Stop button hides (generation finished) -> now resolves with ONLY the new turn's image
    stopBtn.hidden = true;
    const res = await waitPromise;
    expect(res.ok).toBe(true);
    expect(res.images).toHaveLength(1);
    expect(res.images[0]?.originalUrl).toBe(
      "https://lh3.googleusercontent.com/fresh_gen=s512",
    );
  });

  test("submitGeminiComposer waits for visible Stop button to clear before calling onBeforeSubmit and clicking send", async () => {
    win.document.body.innerHTML = `
      <button id="stop-btn" data-test-id="stop-button" aria-label="Stop generating"></button>
      <button id="send-btn" data-test-id="send-button" aria-label="Send message"></button>
    `;
    const stopBtn = win.document.getElementById("stop-btn") as unknown as HTMLElement;
    const sendBtn = win.document.getElementById("send-btn") as unknown as HTMLButtonElement;
    Object.defineProperty(stopBtn, "offsetParent", {
      configurable: true,
      get: () => (stopBtn.hidden ? null : {}),
    });
    Object.defineProperty(sendBtn, "offsetParent", {
      configurable: true,
      get: () => ({}),
    });
    stopBtn.hidden = false;

    const events: string[] = [];
    sendBtn.addEventListener("click", () => events.push("click"));

    setTimeout(() => {
      events.push("stop_cleared");
      stopBtn.hidden = true;
    }, 30);

    const res = await submitGeminiComposer(win.document as unknown as Document, {
      readyTimeoutMs: 500,
      pollMs: 10,
      onBeforeSubmit: () => events.push("snapshot"),
    });

    expect(res).toEqual({ ok: true, method: "button" });
    expect(events).toEqual(["stop_cleared", "snapshot", "click"]);
  });

  test("submitGeminiComposer fails if Stop button remains visible past timeout", async () => {
    win.document.body.innerHTML = `
      <button id="stop-btn" data-test-id="stop-button" aria-label="Stop generating"></button>
      <button id="send-btn" data-test-id="send-button" aria-label="Send message"></button>
    `;
    const stopBtn = win.document.getElementById("stop-btn") as unknown as HTMLElement;
    Object.defineProperty(stopBtn, "offsetParent", {
      configurable: true,
      get: () => ({}),
    });

    const res = await submitGeminiComposer(win.document as unknown as Document, {
      readyTimeoutMs: 40,
      pollMs: 10,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain("仍在生成");
  });

  test("waitForNewGeminiImage succeeds inside a shared outer response-container and ignores non-composer or CSS-hidden Stop buttons", async () => {
    win.document.body.innerHTML = `
      <response-container id="outer-wrap">
        <model-response id="turn-1">
          <img src="https://lh3.googleusercontent.com/turn1=s512" width="512" height="512" />
        </model-response>
        <button id="unrelated-stop" aria-label="Stop reading aloud"></button>
      </response-container>
      <div class="input-area-container">
        <button id="hidden-stop" data-test-id="stop-button" aria-label="Stop generating" style="visibility: hidden"></button>
      </div>
    `;
    const unrelatedStop = win.document.getElementById("unrelated-stop") as unknown as HTMLElement;
    const hiddenStop = win.document.getElementById("hidden-stop") as unknown as HTMLElement;
    Object.defineProperty(unrelatedStop, "offsetParent", {
      configurable: true,
      get: () => ({}),
    });
    Object.defineProperty(hiddenStop, "offsetParent", {
      configurable: true,
      get: () => ({}),
    });

    const g = globalThis as Record<string, unknown>;
    const prevElement = g.Element;
    const prevGetComputedStyle = g.getComputedStyle;
    g.Element = win.Element;
    g.getComputedStyle = win.getComputedStyle.bind(win);

    try {
      const doc = win.document as unknown as Document;
      const snapshot = captureResponseTurnSnapshot(doc);
      const waitPromise = waitForNewGeminiImage(
        doc,
        "https://gemini.google.com/app/test",
        ["https://lh3.googleusercontent.com/turn1"],
        {
          timeoutMs: 500,
          settleMs: 10,
          pollMs: 15,
          baselineTurnSnapshot: snapshot,
        },
      );

      const outerWrap = win.document.getElementById("outer-wrap")!;
      const newTurn = win.document.createElement("model-response");
      newTurn.innerHTML = `<generated-image><img src="https://lh3.googleusercontent.com/turn2=s512" width="512" height="512" /></generated-image>`;
      outerWrap.appendChild(newTurn);

      const res = await waitPromise;
      expect(res.ok).toBe(true);
      expect(res.images).toHaveLength(1);
      expect(res.images[0]?.originalUrl).toBe(
        "https://lh3.googleusercontent.com/turn2=s512",
      );
    } finally {
      if (prevElement === undefined) delete g.Element;
      else g.Element = prevElement;
      if (prevGetComputedStyle === undefined) delete g.getComputedStyle;
      else g.getComputedStyle = prevGetComputedStyle;
    }
  });

  test("waitForNewGeminiImage supports React/StyleX data-test-id='model-response' and waits for data-turn-status='settled'", async () => {
    win.document.body.innerHTML = `
      <main id="chat">
        <section aria-label="Gemini (turn 9)" data-test-id="model-response" data-turn-status="settled">
          <div data-model-response-turn-id="r_prev">
            <div data-testid="image-media-container">
              <button>
                <img src="https://lh3.google.com/gg/OLD_TURN9=s1344-rw" width="1344" height="768" />
              </button>
            </div>
          </div>
        </section>
      </main>
    `;

    const doc = win.document as unknown as Document;
    const snapshot = captureResponseTurnSnapshot(doc);
    const waitPromise = waitForNewGeminiImage(
      doc,
      "https://gemini.google.com/app/test",
      ["https://lh3.google.com/gg/OLD_TURN9"],
      {
        timeoutMs: 1000,
        settleMs: 10,
        pollMs: 15,
        baselineTurnSnapshot: snapshot,
      },
    );

    const chat = win.document.getElementById("chat")!;
    let resolvedEarly = false;
    void waitPromise.then(() => {
      resolvedEarly = true;
    });

    // New turn arrives still streaming (not yet settled)
    const newTurn = win.document.createElement("section");
    newTurn.setAttribute("aria-label", "Gemini (turn 10)");
    newTurn.setAttribute("data-test-id", "model-response");
    newTurn.setAttribute("data-turn-status", "streaming");
    newTurn.innerHTML = `
      <div data-model-response-turn-id="r_new">
        <div data-testid="image-media-container">
          <button>
            <img alt="Shot 16 high-five keyframe, AI generated" src="https://lh3.google.com/gg/NEW_TURN10=s1344-rw" width="1344" height="768" />
          </button>
        </div>
      </div>
    `;
    chat.appendChild(newTurn);

    await new Promise((r) => setTimeout(r, 40));
    expect(resolvedEarly).toBe(false);

    // Turn settles -> resolves with the new image upgraded to =s0
    newTurn.setAttribute("data-turn-status", "settled");
    const res = await waitPromise;
    expect(res.ok).toBe(true);
    expect(res.images).toHaveLength(1);
    expect(res.images[0]?.originalUrl).toBe("https://lh3.google.com/gg/NEW_TURN10=s1344-rw");
    expect(res.images[0]?.fullResUrl).toBe("https://lh3.google.com/gg/NEW_TURN10=s0");
  });
});
