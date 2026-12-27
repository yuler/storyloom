import { describe, expect, test } from "bun:test";
import { runAutoPatchLoop } from "../src/lib/autoPatchLoop.ts";
import { submitGeminiComposer } from "../src/lib/injector.ts";
import {
  findGeminiSendButton,
  isGeminiSendButtonDisabled,
  type SendButtonElementLike,
  type SendButtonQueryDocument,
} from "../src/lib/geminiSelectors.ts";
import {
  matchesBaselineScope,
  normalizePersistedBaseline,
} from "../src/lib/patchStorage.ts";
import {
  computeQueueEventSignature,
  evaluateSseRefresh,
} from "../src/lib/sseClient.ts";
import type {
  EpisodeKeyframeSlot,
  ExtractedImage,
  ReferenceImageCandidate,
} from "../src/lib/types.ts";

describe("geminiSelectors send button matching", () => {
  test("skips disabled, aria-disabled, and stop buttons and prefers visible send button", () => {
    const disabledBtn: SendButtonElementLike = {
      disabled: true,
      offsetParent: {},
      getAttribute: () => "Send message",
    };
    const stopBtn: SendButtonElementLike = {
      disabled: false,
      offsetParent: {},
      getAttribute: (name) => (name === "aria-label" ? "Stop generating" : null),
      matches: () => true,
    };
    const hiddenBtn: SendButtonElementLike = {
      disabled: false,
      offsetParent: null,
      getAttribute: () => "Send",
    };
    const visibleBtn: SendButtonElementLike = {
      disabled: false,
      offsetParent: {},
      getAttribute: () => "发送",
    };

    expect(isGeminiSendButtonDisabled(disabledBtn)).toBe(true);
    expect(isGeminiSendButtonDisabled(stopBtn)).toBe(true);
    expect(isGeminiSendButtonDisabled(visibleBtn)).toBe(false);

    const doc: SendButtonQueryDocument = {
      querySelectorAll(selector: string) {
        if (selector === "button[data-test-id='send-button']") {
          return [disabledBtn, stopBtn, hiddenBtn];
        }
        if (selector === "button[aria-label*='发送']") {
          return [visibleBtn];
        }
        return [];
      },
    };

    expect(findGeminiSendButton<SendButtonElementLike>(doc)).toBe(visibleBtn);
  });

  test("falls back to hidden enabled send button when no visible button exists", () => {
    const hiddenBtn: SendButtonElementLike = {
      disabled: false,
      offsetParent: null,
      getAttribute: () => "Send",
    };
    const doc: SendButtonQueryDocument = {
      querySelectorAll(selector: string) {
        return selector === "button.send-button" ? [hiddenBtn] : [];
      },
    };
    expect(findGeminiSendButton<SendButtonElementLike>(doc)).toBe(hiddenBtn);
  });
});

describe("patchStorage baseline serialization & scoping", () => {
  test("normalizes valid records, dedupes keys, and drops expired entries", () => {
    const now = 1_700_000_000_000;
    const normalized = normalizePersistedBaseline(
      {
        keys: ["img-a", "img-a", " ", "img-b"],
        tabId: 42,
        chatId: "chat_123",
        updatedAt: now - 10_000,
      },
      now,
    );
    expect(normalized).toEqual({
      keys: ["img-a", "img-b"],
      tabId: 42,
      chatId: "chat_123",
      updatedAt: now - 10_000,
    });

    const expired = normalizePersistedBaseline(
      {
        keys: ["img-a"],
        updatedAt: now - 25 * 60 * 60 * 1000,
      },
      now,
    );
    expect(expired).toBeNull();
    expect(normalizePersistedBaseline(null, now)).toBeNull();
  });

  test("matches baseline scope by chatId first, falling back to tabId", () => {
    const withChat = {
      keys: ["a"],
      tabId: 10,
      chatId: "c1",
      updatedAt: Date.now(),
    };
    expect(matchesBaselineScope(withChat, { tabId: 99, chatId: "c1" })).toBe(true);
    expect(matchesBaselineScope(withChat, { tabId: 10, chatId: "c2" })).toBe(false);

    const withoutChat = {
      keys: ["a"],
      tabId: 10,
      updatedAt: Date.now(),
    };
    expect(matchesBaselineScope(withoutChat, { tabId: 10 })).toBe(true);
    expect(matchesBaselineScope(withoutChat, { tabId: 11 })).toBe(false);
  });
});

describe("sseClient refresh evaluation", () => {
  test("refreshes on data_changed and generation_updated events", () => {
    expect(
      evaluateSseRefresh({
        eventType: "data_changed",
        rawData: JSON.stringify({ resources: ["episodes"] }),
        prevQueueSignature: null,
      }),
    ).toEqual({ shouldRefresh: true, nextQueueSignature: null });

    expect(
      evaluateSseRefresh({
        eventType: "generation_updated",
        rawData: "{}",
        prevQueueSignature: "false|",
      }),
    ).toEqual({ shouldRefresh: true, nextQueueSignature: "false|" });
  });

  test("ignores initial queue snapshot and refreshes only when queue signature changes", () => {
    const snap1 = JSON.stringify({
      running: true,
      tasks: [{ id: "t1", status: "running" }],
    });
    const snap2 = JSON.stringify({
      running: false,
      tasks: [{ id: "t1", status: "done" }],
    });

    const sig1 = computeQueueEventSignature(snap1);
    expect(sig1).toBe("true|t1:running");

    const initial = evaluateSseRefresh({
      eventType: "message",
      rawData: snap1,
      prevQueueSignature: null,
    });
    expect(initial).toEqual({ shouldRefresh: false, nextQueueSignature: sig1 });

    const same = evaluateSseRefresh({
      eventType: "message",
      rawData: snap1,
      prevQueueSignature: initial.nextQueueSignature,
    });
    expect(same).toEqual({ shouldRefresh: false, nextQueueSignature: sig1 });

    const changed = evaluateSseRefresh({
      eventType: "message",
      rawData: snap2,
      prevQueueSignature: same.nextQueueSignature,
    });
    expect(changed.shouldRefresh).toBe(true);
    expect(changed.nextQueueSignature).toBe("false|t1:done");
  });
});

describe("runAutoPatchLoop", () => {
  const SLOTS: EpisodeKeyframeSlot[] = [
    {
      key: "sht:s1",
      shotGroupKey: "sht:s1",
      order: 1,
      label: "镜头 01",
      shotId: "s1",
      frameRole: "first",
      hasImage: false,
      prompt: "第一镜画面",
      characterIds: [],
      projectAssetIds: [],
    },
    {
      key: "sht:s2",
      shotGroupKey: "sht:s2",
      order: 2,
      label: "镜头 02",
      shotId: "s2",
      frameRole: "first",
      hasImage: false,
      prompt: "第二镜画面",
      characterIds: [],
      projectAssetIds: [],
    },
  ];

  test("runs sequentially across all queued slots, persisting baselines and removing completed slots", async () => {
    const events: string[] = [];
    const completed: string[] = [];
    let turn = 0;

    const result = await runAutoPatchLoop({
      slots: SLOTS,
      tabId: 7,
      episodeId: "ep_1",
      apiUrl: "http://127.0.0.1:17321",
      refineNote: "保持画风一致",
      resolveRefsForSlot: () => [],
      signal: new AbortController().signal,
      postInjectDelayMs: 0,
      betweenTurnsDelayMs: 0,
      onSlotCompleted: (key) => {
        completed.push(key);
      },
      deps: {
        scanTab: async () => ({
          chatTitle: "Test",
          chatId: "chat_1",
          pageUrl: "https://gemini.google.com/app/chat_1",
          images:
            turn === 0
              ? []
              : [
                  {
                    index: 1,
                    originalUrl: "https://lh3.googleusercontent.com/img1=s512",
                    fullResUrl: "https://lh3.googleusercontent.com/img1=s0",
                    alt: "",
                  },
                ],
        }),
        saveBaseline: async (_scope, keys) => {
          events.push(`baseline:${Array.from(keys).length}`);
        },
        clearBaseline: async () => {
          events.push("clearBaseline");
        },
        fetchRefFile: async () => ({
          name: "ref.png",
          mimeType: "image/png",
          base64: "",
        }),
        injectTab: async (_tabId, payload) => {
          events.push(`inject:${payload.prompt.includes("第一镜") ? "1" : "2"}`);
          return { ok: true, textInjected: true, filesAttached: 0 };
        },
        submitTab: async () => {
          events.push("submit");
          return { ok: true, method: "button" };
        },
        waitForImage: async () => {
          turn += 1;
          const img: ExtractedImage = {
            index: turn,
            originalUrl: `https://lh3.googleusercontent.com/img${turn}=s512`,
            fullResUrl: `https://lh3.googleusercontent.com/img${turn}=s0`,
            alt: "",
          };
          events.push(`wait:${turn}`);
          return { ok: true, images: [img] };
        },
        abortWait: async () => {},
        fetchImage: async (img) => ({
          bytes: new Uint8Array([1, 2, 3]),
          contentType: "image/png",
          usedUrl: img.fullResUrl,
        }),
        uploadSlotImage: async ({ slot }) => {
          events.push(`upload:${slot.key}`);
        },
        sleep: async () => {},
      },
    });

    expect(result).toEqual({
      completedCount: 2,
      totalCount: 2,
      completedKeys: ["sht:s1", "sht:s2"],
      aborted: false,
    });
    expect(completed).toEqual(["sht:s1", "sht:s2"]);
    expect(events).toEqual([
      "baseline:0",
      "inject:1",
      "submit",
      "wait:1",
      "upload:sht:s1",
      "clearBaseline",
      "baseline:1",
      "inject:2",
      "submit",
      "wait:2",
      "upload:sht:s2",
      "clearBaseline",
    ]);
  });

  test("stops cleanly on user abort while preserving already-completed slots", async () => {
    const controller = new AbortController();
    let abortWaitCalled = false;
    const completed: string[] = [];

    const result = await runAutoPatchLoop({
      slots: SLOTS,
      tabId: 7,
      episodeId: "ep_1",
      apiUrl: "http://127.0.0.1:17321",
      refineNote: "",
      resolveRefsForSlot: () => [],
      signal: controller.signal,
      postInjectDelayMs: 0,
      betweenTurnsDelayMs: 0,
      onSlotCompleted: (key) => {
        completed.push(key);
      },
      deps: {
        scanTab: async () => ({
          chatTitle: "Test",
          chatId: "chat_1",
          pageUrl: "https://gemini.google.com/app/chat_1",
          images: [],
        }),
        saveBaseline: async () => {},
        clearBaseline: async () => {},
        fetchRefFile: async () => ({ name: "r.png", mimeType: "image/png", base64: "" }),
        injectTab: async () => ({ ok: true, textInjected: true, filesAttached: 0 }),
        submitTab: async () => ({ ok: true, method: "button" }),
        waitForImage: async () => {
          if (completed.length === 0) {
            return {
              ok: true,
              images: [
                {
                  index: 1,
                  originalUrl: "https://lh3.googleusercontent.com/img1=s512",
                  fullResUrl: "https://lh3.googleusercontent.com/img1=s0",
                  alt: "",
                },
              ],
            };
          }
          controller.abort();
          return { ok: false, images: [], aborted: true };
        },
        abortWait: async () => {
          abortWaitCalled = true;
        },
        fetchImage: async (img) => ({
          bytes: new Uint8Array([1]),
          contentType: "image/png",
          usedUrl: img.fullResUrl,
        }),
        uploadSlotImage: async () => {},
        sleep: async () => {},
      },
    });

    expect(abortWaitCalled).toBe(true);
    expect(completed).toEqual(["sht:s1"]);
    expect(result).toEqual({
      completedCount: 1,
      totalCount: 2,
      completedKeys: ["sht:s1"],
      aborted: true,
    });
  });

  test("stops cleanly on timeout and reports failed slot", async () => {
    const result = await runAutoPatchLoop({
      slots: SLOTS,
      tabId: 7,
      episodeId: "ep_1",
      apiUrl: "http://127.0.0.1:17321",
      refineNote: "",
      resolveRefsForSlot: () => [],
      signal: new AbortController().signal,
      postInjectDelayMs: 0,
      betweenTurnsDelayMs: 0,
      deps: {
        scanTab: async () => ({
          chatTitle: "Test",
          chatId: "chat_1",
          pageUrl: "https://gemini.google.com/app/chat_1",
          images: [],
        }),
        saveBaseline: async () => {},
        clearBaseline: async () => {},
        fetchRefFile: async () => ({ name: "r.png", mimeType: "image/png", base64: "" }),
        injectTab: async () => ({ ok: true, textInjected: true, filesAttached: 0 }),
        submitTab: async () => ({ ok: true, method: "button" }),
        waitForImage: async () => ({
          ok: false,
          images: [],
          timedOut: true,
          error: "等待 Gemini 出图超时（90s）。",
        }),
        abortWait: async () => {},
        fetchImage: async (img) => ({
          bytes: new Uint8Array([1]),
          contentType: "image/png",
          usedUrl: img.fullResUrl,
        }),
        uploadSlotImage: async () => {},
        sleep: async () => {},
      },
    });

    expect(result).toEqual({
      completedCount: 0,
      totalCount: 2,
      completedKeys: [],
      aborted: false,
      failedSlotLabel: "镜头 01",
      error: "等待 Gemini 出图超时（90s）。",
    });
  });

  const REF: ReferenceImageCandidate = {
    id: "char:1",
    kind: "character",
    label: "阿智",
    assetUrl: "http://127.0.0.1:17321/api/assets/ref.png",
    defaultSelected: true,
  };

  function baseDeps(overrides: Partial<Parameters<typeof runAutoPatchLoop>[0]["deps"]> = {}) {
    const calls: string[] = [];
    const deps = {
      scanTab: async () => ({
        chatTitle: "Test",
        chatId: "chat_1",
        pageUrl: "https://gemini.google.com/app/chat_1",
        images: [],
      }),
      saveBaseline: async () => {},
      clearBaseline: async () => {},
      fetchRefFile: async () => ({ name: "r.png", mimeType: "image/png", base64: "" }),
      injectTab: async () => ({ ok: true, textInjected: true, filesAttached: 1 }),
      submitTab: async () => {
        calls.push("submit");
        return { ok: true as const, method: "button" as const };
      },
      waitForImage: async () => ({
        ok: true,
        images: [
          {
            index: 1,
            originalUrl: "https://lh3.googleusercontent.com/img1=s512",
            fullResUrl: "https://lh3.googleusercontent.com/img1=s0",
            alt: "",
          },
        ],
      }),
      abortWait: async () => {},
      fetchImage: async (img: ExtractedImage) => ({
        bytes: new Uint8Array([1]),
        contentType: "image/png",
        usedUrl: img.fullResUrl,
      }),
      uploadSlotImage: async () => {
        calls.push("upload");
      },
      sleep: async () => {},
      ...overrides,
    };
    return { deps, calls };
  }

  test("does not auto-send when a selected reference image fails to download", async () => {
    const { deps, calls } = baseDeps({
      fetchRefFile: async () => {
        throw new Error("HTTP 404");
      },
    });
    const result = await runAutoPatchLoop({
      slots: SLOTS,
      tabId: 7,
      episodeId: "ep_1",
      apiUrl: "http://127.0.0.1:17321",
      refineNote: "",
      resolveRefsForSlot: () => [REF],
      signal: new AbortController().signal,
      postInjectDelayMs: 0,
      betweenTurnsDelayMs: 0,
      deps,
    });
    expect(calls).toEqual([]);
    expect(result.completedCount).toBe(0);
    expect(result.failedSlotLabel).toBe("镜头 01");
    expect(result.error).toContain("参考图读取失败");
  });

  test("does not auto-send when reference images were not attached", async () => {
    const { deps, calls } = baseDeps({
      injectTab: async () => ({
        ok: true,
        textInjected: true,
        filesAttached: 0,
        error: "参考图自动粘贴失败，请手动粘贴或拖入。",
      }),
    });
    const result = await runAutoPatchLoop({
      slots: SLOTS,
      tabId: 7,
      episodeId: "ep_1",
      apiUrl: "http://127.0.0.1:17321",
      refineNote: "",
      resolveRefsForSlot: () => [REF],
      signal: new AbortController().signal,
      postInjectDelayMs: 0,
      betweenTurnsDelayMs: 0,
      deps,
    });
    expect(calls).toEqual([]);
    expect(result.failedSlotLabel).toBe("镜头 01");
    expect(result.error).toContain("已停止自动发送");
  });
});

describe("submitGeminiComposer send readiness", () => {
  function fakeDoc(state: { disabled: boolean; present: boolean; clicks: number }) {
    const btn = {
      get disabled() {
        return state.disabled;
      },
      offsetParent: {},
      getAttribute: () => "Send message",
      click: () => {
        state.clicks += 1;
      },
    };
    return {
      querySelectorAll: (selector: string) =>
        state.present && selector === "button[data-test-id='send-button']" ? [btn] : [],
      querySelector: () => null,
    } as unknown as Document;
  }

  test("waits for a disabled send button to become enabled before clicking", async () => {
    const state = { disabled: true, present: true, clicks: 0 };
    setTimeout(() => {
      state.disabled = false;
    }, 30);
    const res = await submitGeminiComposer(fakeDoc(state), { readyTimeoutMs: 1000, pollMs: 10 });
    expect(res).toEqual({ ok: true, method: "button" });
    expect(state.clicks).toBe(1);
  });

  test("fails instead of falling back to Enter when the send button stays disabled", async () => {
    const state = { disabled: true, present: true, clicks: 0 };
    const res = await submitGeminiComposer(fakeDoc(state), { readyTimeoutMs: 40, pollMs: 10 });
    expect(res.ok).toBe(false);
    expect(state.clicks).toBe(0);
  });
});

describe("two-stage auto patch loop", () => {
  test("runs all first frames before middle/last frames and pauses after Stage 1 when requested", async () => {
    const slots: EpisodeKeyframeSlot[] = [
      {
        key: "sb:s1",
        shotGroupKey: "sb:s1",
        order: 1,
        label: "镜头 01（首帧）",
        frameRole: "first",
        hasImage: false,
        prompt: "镜1首帧",
        characterIds: [],
        projectAssetIds: [],
      },
      {
        key: "sb:s1::last",
        shotGroupKey: "sb:s1",
        order: 1,
        label: "镜头 01（尾帧）",
        frameRole: "last",
        hasImage: false,
        prompt: "镜1尾帧",
        characterIds: [],
        projectAssetIds: [],
      },
      {
        key: "sb:s2",
        shotGroupKey: "sb:s2",
        order: 2,
        label: "镜头 02（首帧）",
        frameRole: "first",
        hasImage: false,
        prompt: "镜2首帧",
        characterIds: [],
        projectAssetIds: [],
      },
    ];

    let turn = 0;
    const processed: string[] = [];
    const result = await runAutoPatchLoop({
      slots,
      tabId: 1,
      episodeId: "ep_1",
      apiUrl: "http://localhost:3001",
      refineNote: "",
      resolveRefsForSlot: () => [],
      pauseAfterFirstStage: true,
      signal: new AbortController().signal,
      postInjectDelayMs: 0,
      betweenTurnsDelayMs: 0,
      deps: {
        scanTab: async () => ({
          chatTitle: "Test",
          chatId: "chat_1",
          pageUrl: "https://gemini.google.com/app/chat_1",
          images: [],
        }),
        saveBaseline: async () => {},
        clearBaseline: async () => {},
        fetchRefFile: async () => ({ name: "ref.png", mimeType: "image/png", base64: "" }),
        injectTab: async () => ({ ok: true, textInjected: true, filesAttached: 0 }),
        submitTab: async () => ({ ok: true, method: "button" }),
        waitForImage: async () => {
          turn += 1;
          return {
            ok: true,
            images: [
              {
                index: turn,
                originalUrl: `https://lh3.googleusercontent.com/s${turn}=s512`,
                fullResUrl: `https://lh3.googleusercontent.com/s${turn}=s0`,
                alt: "",
              },
            ],
          };
        },
        abortWait: async () => {},
        fetchImage: async (img) => ({
          bytes: new Uint8Array([1, 2, 3]),
          contentType: "image/png",
          usedUrl: img.fullResUrl,
        }),
        uploadSlotImage: async ({ slot }) => {
          processed.push(slot.key);
          return `http://localhost:3001/api/assets/${slot.key}/file`;
        },
        sleep: async () => {},
      },
    });

    expect(result.pausedAfterFirstStage).toBe(true);
    expect(processed).toEqual(["sb:s1", "sb:s2"]);
    expect(result.completedCount).toBe(2);
    expect(result.totalCount).toBe(3);
  });

  test("refreshes firstFrameAssetUrl in memory for Stage 2 when running continuously", async () => {
    const slots: EpisodeKeyframeSlot[] = [
      {
        key: "sb:s1",
        shotGroupKey: "sb:s1",
        order: 1,
        label: "镜头 01（首帧）",
        frameRole: "first",
        hasImage: false,
        prompt: "镜1首帧",
        characterIds: [],
        projectAssetIds: [],
      },
      {
        key: "sb:s1::last",
        shotGroupKey: "sb:s1",
        order: 1,
        label: "镜头 01（尾帧）",
        frameRole: "last",
        hasImage: false,
        prompt: "镜1尾帧",
        characterIds: [],
        projectAssetIds: [],
      },
    ];

    let observedLastAnchor: string | undefined;
    let turn = 0;
    const result = await runAutoPatchLoop({
      slots,
      tabId: 1,
      episodeId: "ep_1",
      apiUrl: "http://localhost:3001",
      refineNote: "",
      resolveRefsForSlot: (slot) => {
        if (slot.frameRole === "last") {
          observedLastAnchor = slot.firstFrameAssetUrl;
        }
        return [];
      },
      signal: new AbortController().signal,
      postInjectDelayMs: 0,
      betweenTurnsDelayMs: 0,
      deps: {
        scanTab: async () => ({
          chatTitle: "Test",
          chatId: "chat_1",
          pageUrl: "https://gemini.google.com/app/chat_1",
          images: [],
        }),
        saveBaseline: async () => {},
        clearBaseline: async () => {},
        fetchRefFile: async () => ({ name: "ref.png", mimeType: "image/png", base64: "" }),
        injectTab: async () => ({ ok: true, textInjected: true, filesAttached: 0 }),
        submitTab: async () => ({ ok: true, method: "button" }),
        waitForImage: async () => {
          turn += 1;
          return {
            ok: true,
            images: [
              {
                index: turn,
                originalUrl: `https://lh3.googleusercontent.com/c${turn}=s512`,
                fullResUrl: `https://lh3.googleusercontent.com/c${turn}=s0`,
                alt: "",
              },
            ],
          };
        },
        abortWait: async () => {},
        fetchImage: async (img) => ({
          bytes: new Uint8Array([1, 2, 3]),
          contentType: "image/png",
          usedUrl: img.fullResUrl,
        }),
        uploadSlotImage: async ({ slot }) =>
          slot.frameRole === "first"
            ? "http://localhost:3001/api/assets/new_first/file"
            : undefined,
        sleep: async () => {},
      },
    });

    expect(result.completedCount).toBe(2);
    expect(observedLastAnchor).toBe("http://localhost:3001/api/assets/new_first/file");
  });
});
