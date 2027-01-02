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
          originalUrl: "https://lh3.googleusercontent.com/gen1.png",
          fullResUrl: "https://lh3.googleusercontent.com/gen1.png",
          alt: "",
          turnIndex: 1,
        },
        {
          index: 2,
          originalUrl: "https://lh3.googleusercontent.com/gen2.png",
          fullResUrl: "https://lh3.googleusercontent.com/gen2.png",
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
      if (url.startsWith("https://lh3.googleusercontent.com/")) {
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

  test("feeds Step 1 setup with images then injects Step 2 shots as text-only with continuity", async () => {
    const scanResult: ScanResult = {
      extractorVersion: EXTRACTOR_VERSION,
      chatTitle: "Setup Chat",
      chatId: "chat_setup_1",
      pageUrl: "https://gemini.google.com/app/chat_setup_1",
      images: [],
    };

    const injectedCalls: Array<{ prompt: string; filesCount: number }> = [];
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
          return [{ id: 88, url: "https://gemini.google.com/app/chat_setup_1" }];
        },
        async sendMessage(
          _tabId: number,
          msg: { type: string; prompt?: string; files?: unknown[] },
        ) {
          if (msg.type === "SCAN_GEMINI_IMAGES_V2") {
            return scanResult;
          }
          if (msg.type === "INJECT_GEMINI_COMPOSER") {
            const filesCount = Array.isArray(msg.files) ? msg.files.length : 0;
            injectedCalls.push({ prompt: msg.prompt ?? "", filesCount });
            return { ok: true, textInjected: true, filesAttached: filesCount };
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

    g.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/assets/")) {
        return new Response(TINY_PNG, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    const panel = createPatchPanel({
      onSelectEpisode: () => {},
      onEpisodeMutated: async () => {},
    });

    await panel.syncContext({
      apiUrl: "http://127.0.0.1:17321",
      apiOnline: true,
      project: { id: "prj_1", name: "Demo" },
      episodes: [{ id: "ep_1", name: "EP01" }],
      episodeId: "ep_1",
      chatId: "chat_setup_1",
      tabId: 88,
      episodeDetail: {
        id: "ep_1",
        name: "EP01",
        storyboard: {
          characterIds: ["chr_1"],
          projectAssetIds: ["pas_1"],
          shots: [
            {
              id: "sb_1",
              order: 1,
              title: "第一镜",
              mode: "i2v",
              characterIds: ["chr_1"],
              projectAssetIds: ["pas_1"],
              keyframes: [{ role: "first", prompt: "办公室里小林坐着" }],
            },
            {
              id: "sb_2",
              order: 2,
              title: "第二镜",
              mode: "i2v",
              characterIds: ["chr_1"],
              projectAssetIds: ["pas_1"],
              keyframes: [{ role: "first", prompt: "小林抬头看屏幕" }],
            },
          ],
        },
      },
      characters: [
        {
          id: "chr_1",
          name: "小林",
          images: [
            {
              id: "img_1",
              kind: "portrait",
              isDefault: true,
              assetUrl: "/api/assets/char1/file",
            },
          ],
        },
      ],
      projectAssets: [
        {
          id: "pas_1",
          projectId: "prj_1",
          kind: "scene",
          name: "办公室工位",
          images: [
            { id: "pai_1", isDefault: true, assetUrl: "/api/assets/scene1/file" },
          ],
        },
      ],
    });

    const setupCard = win.document.getElementById("patch-setup-card") as unknown as HTMLElement;
    const setupBody = win.document.getElementById("patch-setup-body") as unknown as HTMLElement;
    const setupBtn = win.document.getElementById(
      "patch-setup-inject-btn",
    ) as unknown as HTMLButtonElement;
    const refsList = win.document.getElementById("patch-refs-list") as unknown as HTMLElement;
    const injectBtn = win.document.getElementById(
      "patch-inject-btn",
    ) as unknown as HTMLButtonElement;

    // Initial state: setup card expanded with 2 steps (character -> asset), per-shot refs collapsed & 0 images
    expect(setupCard.dataset.fed).toBe("false");
    expect(setupBody.hidden).toBe(false);
    expect(refsList.hidden).toBe(true);
    expect(injectBtn.textContent?.trim()).toBe("填入 Gemini（纯文字）");

    const stepPills = Array.from(
      win.document.querySelectorAll(".patch-setup-step-pill"),
    ) as unknown as HTMLButtonElement[];
    expect(stepPills).toHaveLength(2);
    expect(stepPills[0]!.dataset.active).toBe("true");
    expect(stepPills[0]!.dataset.done).toBe("false");

    // Step 1/2: inject character setup (1 image + captions, ask to continue)
    setupBtn.click();
    await flushMicrotasks();

    expect(injectedCalls).toHaveLength(1);
    expect(injectedCalls[0]!.filesCount).toBe(1);
    expect(injectedCalls[0]!.prompt).toContain("角色图1：角色·小林");
    expect(injectedCalls[0]!.prompt).toContain("请继续发送下一批");
    expect(setupCard.dataset.fed).toBe("false");
    expect(setupBody.hidden).toBe(false);

    // Step 2/2: inject asset setup (1 image + captions + full rules) -> collapses card
    setupBtn.click();
    await flushMicrotasks();

    expect(injectedCalls).toHaveLength(2);
    expect(injectedCalls[1]!.filesCount).toBe(1);
    expect(injectedCalls[1]!.prompt).toContain("素材图1：场景·办公室工位");
    expect(injectedCalls[1]!.prompt).toContain("先不要生成任何图片");
    expect(injectedCalls[1]!.prompt).toContain("请发送第 1 镜");
    expect(setupCard.dataset.fed).toBe("true");
    expect(setupBody.hidden).toBe(true);

    // Open setup picker modal, uncheck asset -> only asset step invalidated, character step stays done
    const setupToggle = win.document.getElementById(
      "patch-setup-toggle",
    ) as unknown as HTMLButtonElement;
    setupToggle.click();
    const pickBtn = win.document.getElementById(
      "patch-setup-pick-btn",
    ) as unknown as HTMLButtonElement;
    pickBtn.click();

    const pickerModal = win.document.getElementById(
      "patch-setup-picker-modal",
    ) as unknown as HTMLElement;
    expect(pickerModal.hidden).toBe(false);
    const pickerCards = Array.from(
      win.document.querySelectorAll(".setup-picker-card"),
    ) as unknown as HTMLButtonElement[];
    expect(pickerCards).toHaveLength(2);

    // Click "仅选角色" -> only 1 step left (character), which is already done!
    const pickCharsBtn = win.document.getElementById(
      "patch-setup-pick-chars",
    ) as unknown as HTMLButtonElement;
    pickCharsBtn.click();
    const pickerPlan = win.document.getElementById(
      "patch-setup-picker-plan",
    ) as unknown as HTMLElement;
    expect(pickerPlan.textContent).toContain("已选 1/2 张 · 分 1 步");
    expect(setupCard.dataset.fed).toBe("true");

    // Re-select all and close picker
    const pickAllBtn = win.document.getElementById(
      "patch-setup-pick-all",
    ) as unknown as HTMLButtonElement;
    pickAllBtn.click();
    const pickerDoneBtn = win.document.getElementById(
      "patch-setup-picker-done",
    ) as unknown as HTMLButtonElement;
    pickerDoneBtn.click();
    expect(pickerModal.hidden).toBe(true);

    // Step 2: select Shot 2 and inject -> 0 images + same-scene continuity lock
    const rows = Array.from(
      win.document.querySelectorAll(".patch-row"),
    ) as unknown as HTMLElement[];
    rows[1]!.click();
    injectBtn.click();
    await flushMicrotasks();

    expect(injectedCalls).toHaveLength(3);
    expect(injectedCalls[2]!.filesCount).toBe(0);
    expect(injectedCalls[2]!.prompt).toContain("这是第 2 镜（共 2 镜）");
    expect(injectedCalls[2]!.prompt).toContain("办公室工位（开场素材图1）");
    expect(injectedCalls[2]!.prompt).toContain("桌子、椅子、窗户");
  });

  test("select-missing queues only empty slots and auto-attaches same-shot first frame for tail frames", async () => {
    const injectedCalls: Array<{ prompt: string; filesCount: number }> = [];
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
          return [{ id: 91, url: "https://gemini.google.com/app/chat_missing" }];
        },
        async sendMessage(
          _tabId: number,
          msg: { type: string; prompt?: string; files?: unknown[] },
        ) {
          if (msg.type === "SCAN_GEMINI_IMAGES_V2") {
            return {
              extractorVersion: EXTRACTOR_VERSION,
              chatTitle: "Missing Chat",
              chatId: "chat_missing",
              pageUrl: "https://gemini.google.com/app/chat_missing",
              images: [],
            };
          }
          if (msg.type === "INJECT_GEMINI_COMPOSER") {
            const filesCount = Array.isArray(msg.files) ? msg.files.length : 0;
            injectedCalls.push({ prompt: msg.prompt ?? "", filesCount });
            return { ok: true, textInjected: true, filesAttached: filesCount };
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

    g.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/assets/")) {
        return new Response(TINY_PNG, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    const panel = createPatchPanel({
      onSelectEpisode: () => {},
      onEpisodeMutated: async () => {},
    });

    await panel.syncContext({
      apiUrl: "http://127.0.0.1:17321",
      apiOnline: true,
      project: { id: "prj_1", name: "Demo" },
      episodes: [{ id: "ep_1", name: "EP01" }],
      episodeId: "ep_1",
      chatId: "chat_missing",
      tabId: 91,
      episodeDetail: {
        id: "ep_1",
        name: "EP01",
        canvas: {
          nodes: [
            { id: "n_shot1", type: "shot", data: { shotId: "sht_1" } },
            { id: "n_img1", type: "image", data: { assetId: "ast_first" } },
          ],
          edges: [
            { source: "n_img1", target: "n_shot1", data: { frameRole: "first" } },
          ],
        },
        shots: [
          {
            id: "sht_1",
            name: "镜 1",
            mode: "i2v",
            sortOrder: 0,
            keyframePrompts: [
              { role: "first", prompt: "首帧画面" },
              { role: "last", prompt: "尾帧动作变化" },
            ],
          },
        ],
      },
      characters: [],
      projectAssets: [],
    });

    const selectMissingBtn = win.document.getElementById(
      "patch-select-missing",
    ) as unknown as HTMLButtonElement;
    const selectAllBtn = win.document.getElementById(
      "patch-select-all",
    ) as unknown as HTMLButtonElement;
    const filterQueueBtn = win.document.getElementById(
      "patch-filter-queue",
    ) as unknown as HTMLButtonElement;
    const injectBtn = win.document.getElementById(
      "patch-inject-btn",
    ) as unknown as HTMLButtonElement;

    expect(selectMissingBtn.hidden).toBe(false);
    expect(selectMissingBtn.textContent).toBe("选缺图 (1)");
    expect(selectAllBtn.hidden).toBe(false);

    selectMissingBtn.click();
    await flushMicrotasks();

    expect(filterQueueBtn.textContent).toBe("待补 (1)");
    expect(selectMissingBtn.hidden).toBe(true);
    expect(selectAllBtn.hidden).toBe(false);
    expect(injectBtn.textContent?.trim()).toBe("填入 Gemini（1 图）");

    injectBtn.click();
    await flushMicrotasks();

    expect(injectedCalls).toHaveLength(1);
    expect(injectedCalls[0]!.filesCount).toBe(1);
    expect(injectedCalls[0]!.prompt).toContain("图1：同镜首帧");
    expect(injectedCalls[0]!.prompt).toContain("请严格以图1（同镜首帧）");
    expect(injectedCalls[0]!.prompt).not.toContain("刚才生成");

    selectAllBtn.click();
    await flushMicrotasks();

    expect(filterQueueBtn.textContent).toBe("待补 (2)");
    expect(selectAllBtn.hidden).toBe(true);
  });
});
