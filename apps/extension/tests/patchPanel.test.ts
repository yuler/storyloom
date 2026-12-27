import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Window } from "happy-dom";
import { EXTRACTOR_VERSION } from "../src/lib/extractor.ts";
import { createPatchPanel, type PatchPanelContext } from "../src/lib/patchPanel.ts";
import type { ScanResult } from "../src/lib/types.ts";

const POPUP_HTML = readFileSync(
  resolve(import.meta.dir, "../public/popup.html"),
  "utf8",
);

const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

async function flushMicrotasks(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe("patchPanel partial backfill failure & retry (happy-dom)", () => {
  let win: Window;
  let savedGlobals: Record<string, unknown>;
  let storageMap: Record<string, unknown>;
  let originalCreateObjectURL: typeof URL.createObjectURL;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL;

  beforeEach(() => {
    win = new Window({ url: "chrome-extension://test/popup.html" });
    win.document.write(POPUP_HTML);
    storageMap = {};
    savedGlobals = {};

    const g = globalThis as Record<string, unknown>;
    const bindings: Record<string, unknown> = {
      window: win,
      document: win.document,
      HTMLElement: win.HTMLElement,
      HTMLButtonElement: win.HTMLButtonElement,
      HTMLSelectElement: win.HTMLSelectElement,
      HTMLImageElement: win.HTMLImageElement,
      HTMLTextAreaElement: win.HTMLTextAreaElement,
      Event: win.Event,
    };
    for (const [k, v] of Object.entries(bindings)) {
      savedGlobals[k] = g[k];
      g[k] = v;
    }

    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = () => "blob:mock-preview";
    URL.revokeObjectURL = () => {};
  });

  afterEach(async () => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;

    const g = globalThis as Record<string, unknown>;
    for (const [k, v] of Object.entries(savedGlobals)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    await win.happyDOM.close();
  });

  test("removes succeeded slot from queue and retries only the remaining failed slot", async () => {
    const scanResult: ScanResult = {
      extractorVersion: EXTRACTOR_VERSION,
      chatTitle: "Patch Chat",
      chatId: "chat_1",
      pageUrl: "https://gemini.google.com/app/chat_1",
      images: [
        {
          index: 1,
          originalUrl: "https://example.com/gen1.png",
          fullResUrl: "https://example.com/gen1.png",
          alt: "",
          turnIndex: 1,
        },
        {
          index: 2,
          originalUrl: "https://example.com/gen2.png",
          fullResUrl: "https://example.com/gen2.png",
          alt: "",
          turnIndex: 1,
        },
      ],
    };

    const g = globalThis as Record<string, unknown>;
    savedGlobals.chrome = g.chrome;
    savedGlobals.fetch = g.fetch;

    g.chrome = {
      storage: {
        local: {
          async get(key: string) {
            return { [key]: storageMap[key] };
          },
          async set(items: Record<string, unknown>) {
            Object.assign(storageMap, items);
          },
        },
      },
      tabs: {
        async query() {
          return [{ id: 42, url: "https://gemini.google.com/app/chat_1" }];
        },
        async sendMessage(_tabId: number, msg: { type: string }) {
          if (msg.type === "SCAN_GEMINI_IMAGES_V2") {
            return scanResult;
          }
          return undefined;
        },
      },
      scripting: {
        async executeScript() {
          return [];
        },
      },
    };

    const uploadedShotIds: string[] = [];
    let failSecondUpload = true;

    g.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://example.com/")) {
        return new Response(TINY_PNG, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      if (url.includes("/api/episodes/ep_1/canvas/images")) {
        const form = init?.body as FormData;
        const shotId = String(form.get("shotId") ?? "");
        uploadedShotIds.push(shotId);
        if (shotId === "sht_2" && failSecondUpload) {
          failSecondUpload = false;
          return new Response(JSON.stringify({ error: "Disk full" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    let mutatedCalls = 0;
    const panel = createPatchPanel({
      onSelectEpisode: () => {},
      onEpisodeMutated: async () => {
        mutatedCalls += 1;
      },
    });

    const ctx: PatchPanelContext = {
      apiUrl: "http://127.0.0.1:17321",
      apiOnline: true,
      project: { id: "prj_1", name: "Demo" },
      episodes: [{ id: "ep_1", name: "EP01" }],
      episodeId: "ep_1",
      episodeDetail: {
        id: "ep_1",
        name: "EP01",
        shots: [
          { id: "sht_1", name: "镜 1", mode: "i2v", imagePrompt: "画面 1", sortOrder: 0 },
          { id: "sht_2", name: "镜 2", mode: "i2v", imagePrompt: "画面 2", sortOrder: 1 },
        ],
      },
      characters: [],
      projectAssets: [],
    };

    await panel.syncContext(ctx);

    // Queue both slots and switch to batch mode
    const checks = Array.from(
      win.document.querySelectorAll(".patch-check"),
    ) as unknown as HTMLButtonElement[];
    expect(checks).toHaveLength(2);
    checks[0]!.click();
    checks[1]!.click();

    const modeBatchBtn = win.document.getElementById(
      "patch-mode-batch",
    ) as unknown as HTMLButtonElement;
    modeBatchBtn.click();

    // Grab latest images from Gemini -> opens backfill confirm modal
    const grabBtn = win.document.getElementById(
      "patch-grab-btn",
    ) as unknown as HTMLButtonElement;
    grabBtn.click();
    await flushMicrotasks();

    const backfillModal = win.document.getElementById(
      "patch-backfill-modal",
    ) as unknown as HTMLElement;
    const backfillList = win.document.getElementById(
      "patch-backfill-list",
    ) as unknown as HTMLElement;
    const backfillConfirmBtn = win.document.getElementById(
      "patch-backfill-confirm",
    ) as unknown as HTMLButtonElement;
    const statusEl = win.document.getElementById(
      "patch-status",
    ) as unknown as HTMLElement;

    expect(backfillModal.hidden).toBe(false);
    expect(backfillList.children.length).toBe(2);

    // First confirm: sht_1 succeeds, sht_2 fails
    backfillConfirmBtn.click();
    await flushMicrotasks();

    expect(uploadedShotIds).toEqual(["sht_1", "sht_2"]);
    expect(mutatedCalls).toBe(1);
    expect(backfillModal.hidden).toBe(false);
    expect(backfillList.children.length).toBe(1);
    expect(
      (backfillList.children[0] as unknown as HTMLElement).dataset.slotKey,
    ).toBe("sht:sht_2");
    expect(statusEl.dataset.tone).toBe("error");
    expect(statusEl.textContent).toContain("部分回填失败");
    expect(statusEl.textContent).toContain("Disk full");

    // Verify persisted queue only retains sht_2
    const savedQueues = storageMap.storyloom_ext_patch_queues_v1 as Record<
      string,
      string[]
    >;
    expect(savedQueues.ep_1).toEqual(["sht:sht_2"]);

    // Retry confirm: only sht_2 is uploaded, modal closes, queue becomes empty
    backfillConfirmBtn.click();
    await flushMicrotasks();

    expect(uploadedShotIds).toEqual(["sht_1", "sht_2", "sht_2"]);
    expect(mutatedCalls).toBe(2);
    expect(backfillModal.hidden).toBe(true);
    expect(statusEl.dataset.tone).toBe("success");
    expect(statusEl.textContent).toContain("已精准回填 1 帧");
    expect(
      (storageMap.storyloom_ext_patch_queues_v1 as Record<string, string[]>)
        .ep_1,
    ).toBeUndefined();
  });
});
