import { describe, expect, test } from "bun:test";
import { unzipSync } from "fflate";
import { downloadImagesBatch, fetchSingleImage } from "../src/lib/downloader.ts";
import {
  extractGeminiModelImages,
  type DocumentLike,
  type ImageElementLike,
} from "../src/lib/extractor.ts";
import { checkGeminiSelectorsHealth } from "../src/lib/geminiSelectors.ts";
import {
  buildArchiveFilename,
  extensionFromMimeOrUrl,
  formatSequenceFilename,
  normalizeArchiveFilename,
  slugifyTitle,
} from "../src/lib/naming.ts";
import {
  canonicalImageKey,
  extractChatIdFromUrl,
  isGoogleAvatarUrl,
  upgradeToFullResUrl,
} from "../src/lib/url.ts";
import {
  CANVAS_ONLY_KEY,
  CHARACTER_FIXED_IMAGE_COUNT,
  computeCharacterAssignments,
  computeEpisodeAssignments,
  extractEpisodeShotOptions,
} from "../src/lib/mapping.ts";
import { findOverwrittenCharacterImageParts } from "../src/lib/popupConfirm.ts";
import { buildUploadPlan } from "../src/lib/popupTransfer.ts";
import {
  buildThumbTargetOptions,
  getAssignmentTone,
  invertSelection,
  partitionCharactersForProject,
  selectLastIndices,
  toggleSelectionWithRange,
} from "../src/lib/selection.ts";
import {
  DEFAULT_STORYLOOM_API_URL,
  normalizeApiUrl,
  StoryloomClient,
  uploadImagesBatch,
} from "../src/lib/storyloom.ts";
import { createZipBytes } from "../src/lib/zip.ts";

describe("url helpers", () => {
  test("upgrades googleusercontent image URLs to =s0 while preserving query params", () => {
    expect(
      upgradeToFullResUrl(
        "https://lh3.googleusercontent.com/gg-dl/ABC123=s512-rj?token=xyz",
      ),
    ).toBe("https://lh3.googleusercontent.com/gg-dl/ABC123=s0?token=xyz");

    expect(
      upgradeToFullResUrl("https://lh3.googleusercontent.com/gg-dl/ABC123"),
    ).toBe("https://lh3.googleusercontent.com/gg-dl/ABC123=s0");
  });

  test("leaves non-google and blob/data URLs untouched", () => {
    expect(upgradeToFullResUrl("blob:https://gemini.google.com/abc")).toBe(
      "blob:https://gemini.google.com/abc",
    );
    expect(upgradeToFullResUrl("https://example.com/a.png=s512")).toBe(
      "https://example.com/a.png=s512",
    );
  });

  test("detects Google profile avatar URLs", () => {
    expect(isGoogleAvatarUrl("https://lh3.googleusercontent.com/a/ACg8oc=s64")).toBe(true);
    expect(isGoogleAvatarUrl("https://lh3.googleusercontent.com/gg-dl/XYZ=s512")).toBe(false);
  });

  test("canonicalImageKey deduplicates same image with different size suffixes", () => {
    const thumb = canonicalImageKey("https://lh3.googleusercontent.com/gg-dl/IMG1=s256-rj");
    const full = canonicalImageKey("https://lh3.googleusercontent.com/gg-dl/IMG1=s0");
    expect(thumb).toBe(full);
  });

  test("extracts chatId from /app and /u/1/app and /gem URLs", () => {
    expect(
      extractChatIdFromUrl("https://gemini.google.com/u/1/app/c3cf5361a61093fd?pli=1"),
    ).toBe("c3cf5361a61093fd");
    expect(
      extractChatIdFromUrl("https://gemini.google.com/app/abcdef123456"),
    ).toBe("abcdef123456");
    expect(
      extractChatIdFromUrl("https://gemini.google.com/u/0/gem/my-gem/chat999"),
    ).toBe("chat999");
  });
});

describe("naming helpers", () => {
  test("builds archive filename with yyyymmdd and chat title or chatId fallback", () => {
    const date = new Date(2026, 11, 22);
    expect(
      buildArchiveFilename({
        date,
        chatTitle: "分镜角色设计 - Google Gemini",
        chatId: "c3cf5361a61093fd",
      }),
    ).toBe("20261222-分镜角色设计-images.zip");

    expect(
      buildArchiveFilename({
        date,
        chatTitle: "Google Gemini",
        chatId: "c3cf5361a61093fd",
      }),
    ).toBe("20261222-c3cf5361a61093fd-images.zip");
  });

  test("slugifies unsafe characters cleanly", () => {
    expect(slugifyTitle("Shot 01: Hero / Rain?")).toBe("Shot-01-Hero-Rain");
  });

  test("normalizes user-edited archive filenames", () => {
    expect(normalizeArchiveFilename("my export", "fallback.zip")).toBe("my-export.zip");
    expect(normalizeArchiveFilename("  ", "fallback.zip")).toBe("fallback.zip");
  });

  test("formats sequence numbers with 2 digits under 100 and 3 digits at 100+", () => {
    expect(formatSequenceFilename(1, 12, "png")).toBe("01.png");
    expect(formatSequenceFilename(12, 12, "jpg")).toBe("12.jpg");
    expect(formatSequenceFilename(5, 100, "webp")).toBe("005.webp");
  });

  test("maps MIME types and URLs to file extensions", () => {
    expect(extensionFromMimeOrUrl("image/jpeg; charset=utf-8")).toBe("jpg");
    expect(extensionFromMimeOrUrl("image/webp")).toBe("webp");
    expect(extensionFromMimeOrUrl(null, "https://example.com/pic.jpeg?x=1")).toBe("jpg");
    expect(extensionFromMimeOrUrl(null, "https://lh3.googleusercontent.com/gg-dl/abc=s0")).toBe(
      "png",
    );
  });
});

describe("DOM image extractor", () => {
  function mockImg(
    src: string,
    ancestors: string[],
    opts?: Partial<ImageElementLike>,
  ): ImageElementLike {
    return {
      src,
      alt: opts?.alt ?? "",
      naturalWidth: opts?.naturalWidth ?? 1024,
      naturalHeight: opts?.naturalHeight ?? 1024,
      closest(selector: string) {
        const parts = selector.split(",").map((s) => s.trim());
        return parts.some((p) => ancestors.includes(p)) ? {} : null;
      },
    };
  }

  test("keeps only model-generated images in DOM order and excludes user uploads/avatars/dupes", () => {
    const imgs: ImageElementLike[] = [
      // User uploaded reference image -> excluded
      mockImg("https://lh3.googleusercontent.com/gg-dl/USER1=s512", ["user-query"]),
      // Avatar inside header -> excluded
      mockImg("https://lh3.googleusercontent.com/a/AVATAR=s64", ["header"], {
        naturalWidth: 64,
        naturalHeight: 64,
      }),
      // First model generated image -> #1
      mockImg("https://lh3.googleusercontent.com/gg-dl/MODEL1=s512", [
        "model-response",
        "generated-image",
      ]),
      // Duplicate preview of MODEL1 at different size -> deduped
      mockImg("https://lh3.googleusercontent.com/gg-dl/MODEL1=s1024", ["model-response"]),
      // Small icon inside model response -> excluded
      mockImg("https://gemini.google.com/icon.png", ["model-response"], {
        naturalWidth: 24,
        naturalHeight: 24,
      }),
      // Second model generated image -> #2
      mockImg("https://lh3.googleusercontent.com/gg-dl/MODEL2=s512", [
        "model-response",
        "generated-image",
      ]),
    ];

    const doc: DocumentLike = {
      title: "Cyberpunk Storyboard - Google Gemini",
      querySelector(selector: string) {
        if (selector.includes("model-response")) return { textContent: null };
        if (selector === ".conversation-title") return { textContent: "Cyberpunk Storyboard" };
        return null;
      },
      querySelectorAll() {
        return imgs;
      },
    };

    const result = extractGeminiModelImages(
      doc,
      "https://gemini.google.com/u/1/app/c3cf5361a61093fd?pli=1",
    );

    expect(result.chatTitle).toBe("Cyberpunk Storyboard");
    expect(result.chatId).toBe("c3cf5361a61093fd");
    expect(result.images).toHaveLength(2);
    expect(result.images[0]?.index).toBe(1);
    expect(result.images[0]?.fullResUrl).toBe(
      "https://lh3.googleusercontent.com/gg-dl/MODEL1=s0",
    );
    expect(result.images[1]?.index).toBe(2);
    expect(result.images[1]?.fullResUrl).toBe(
      "https://lh3.googleusercontent.com/gg-dl/MODEL2=s0",
    );
  });

  test("does not drop generated-image elements when prompt alt contains 'avatar'", () => {
    const imgs: ImageElementLike[] = [
      mockImg(
        "blob:https://gemini.google.com/c28a1716-9393-4c84-9995-bc71a028a98e",
        ["generated-image", "single-image"],
        { alt: "A cute 1:1 chibi anime avatar of the adult Asian male, AI generated" },
      ),
      mockImg(
        "blob:https://gemini.google.com/e13280e1-c01f-4bfe-bc67-152ef115dc0d",
        ["generated-image", "single-image"],
        { alt: "A Live2D anime character design model sheet, AI generated" },
      ),
      mockImg(
        "blob:https://gemini.google.com/af8dc274-bd44-40fa-aa6c-ea77ca619fca",
        ["generated-image", "single-image"],
        { alt: "A soft watercolor character design turnaround sheet, AI generated" },
      ),
    ];

    const doc: DocumentLike = {
      title: "Google Gemini",
      querySelector(selector: string) {
        if (selector.includes("generated-image")) return { textContent: null };
        return null;
      },
      querySelectorAll() {
        return imgs;
      },
    };

    const result = extractGeminiModelImages(doc, "https://gemini.google.com/app/abc");
    expect(result.images).toHaveLength(3);
    expect(result.images.map((i) => i.index)).toEqual([1, 2, 3]);
  });

  test("extracts images from React/StyleX model-response sections with image-media-container", () => {
    const turn1 = {};
    const turn2 = {};
    const imgs: ImageElementLike[] = [
      // User uploaded reference image outside model-response -> excluded
      mockImg("https://lh3.google.com/gg/USER_REF=s512-rw", ["[data-test-id='user-query']"]),
      // First model turn with avatar word in prompt alt -> kept because inside image-media-container
      {
        src: "https://lh3.google.com/gg/TURN1_IMG=s1344-rw",
        alt: "A 2D chibi anime avatar keyframe, AI generated",
        naturalWidth: 1344,
        naturalHeight: 768,
        closest(selector: string) {
          const parts = selector.split(",").map((s) => s.trim());
          if (parts.includes("[data-test-id='model-response']")) return turn1;
          if (parts.includes("[data-testid='image-media-container']")) return {};
          return null;
        },
      },
      // Second model turn -> turnIndex 2
      {
        src: "https://lh3.google.com/gg/TURN2_IMG=s1344-rw",
        alt: "Shot 16 high-five keyframe, AI generated",
        naturalWidth: 1344,
        naturalHeight: 768,
        closest(selector: string) {
          const parts = selector.split(",").map((s) => s.trim());
          if (parts.includes("[data-test-id='model-response']")) return turn2;
          if (parts.includes("[data-testid='image-media-container']")) return {};
          return null;
        },
      },
    ];

    const doc: DocumentLike = {
      title: "Google Gemini",
      querySelector(selector: string) {
        if (selector.includes("[data-test-id='model-response']")) return { textContent: null };
        return null;
      },
      querySelectorAll() {
        return imgs;
      },
    };

    const result = extractGeminiModelImages(doc, "https://gemini.google.com/app/abc", {
      requireModelContainer: true,
    });
    expect(result.images).toHaveLength(2);
    expect(result.images[0]?.turnIndex).toBe(1);
    expect(result.images[0]?.fullResUrl).toBe("https://lh3.google.com/gg/TURN1_IMG=s0");
    expect(result.images[1]?.turnIndex).toBe(2);
    expect(result.images[1]?.fullResUrl).toBe("https://lh3.google.com/gg/TURN2_IMG=s0");
  });
});

describe("downloader and zip bundler", () => {
  test("falls back to originalUrl when fullResUrl fails", async () => {
    const calls: string[] = [];
    const res = await fetchSingleImage(
      {
        index: 1,
        originalUrl: "https://lh3.googleusercontent.com/gg-dl/A=s512",
        fullResUrl: "https://lh3.googleusercontent.com/gg-dl/A=s0",
        alt: "",
      },
      1,
      async (url) => {
        calls.push(url);
        if (url.endsWith("=s0")) throw new Error("HTTP 403");
        return {
          bytes: new Uint8Array([1, 2, 3]),
          contentType: "image/png",
          usedUrl: url,
        };
      },
    );

    expect(calls).toEqual([
      "https://lh3.googleusercontent.com/gg-dl/A=s0",
      "https://lh3.googleusercontent.com/gg-dl/A=s512",
    ]);
    expect(res.usedUrl).toBe("https://lh3.googleusercontent.com/gg-dl/A=s512");
  });

  test("skips failed images while preserving original sequence numbers and builds valid ZIP", async () => {
    const images = [1, 2, 3, 4].map((index) => ({
      index,
      originalUrl: `https://example.com/${index}.png`,
      fullResUrl: `https://example.com/${index}.png`,
      alt: "",
    }));

    const batch = await downloadImagesBatch({
      images,
      tabId: 1,
      concurrency: 2,
      fetchImage: async (img) => {
        if (img.index === 3) {
          throw new Error("HTTP 404");
        }
        return {
          bytes: new Uint8Array([img.index, 9, 9]),
          contentType: img.index === 2 ? "image/webp" : "image/png",
          usedUrl: img.fullResUrl,
        };
      },
    });

    expect(batch.failures).toEqual([
      { index: 3, url: "https://example.com/3.png", reason: "HTTP 404" },
    ]);
    expect(batch.entries.map((e) => e.filename)).toEqual(["01.png", "02.webp", "04.png"]);

    const zipBytes = createZipBytes(batch.entries);
    const unzipped = unzipSync(zipBytes);
    expect(Object.keys(unzipped).sort()).toEqual(["01.png", "02.webp", "04.png"]);
    expect(Array.from(unzipped["04.png"]!)).toEqual([4, 9, 9]);
  });
});

describe("episode shot and character mapping", () => {
  const sampleImages = [1, 2, 3].map((index) => ({
    index,
    originalUrl: `https://example.com/${index}.png`,
    fullResUrl: `https://example.com/${index}.png`,
    alt: "",
  }));

  test("extracts storyboard + extra canvas shots and detects existing keyframe images", () => {
    const shots = extractEpisodeShotOptions({
      id: "ep_1",
      name: "Ep 1",
      storyboard: {
        shots: [
          { id: "sb_1", order: 1, title: "开场", imageAssetId: "ast_1", syncedShotId: "sht_1" },
          { id: "sb_2", order: 2, title: "特写", imageAssetId: null, syncedShotId: "sht_2" },
        ],
      },
      shots: [
        { id: "sht_1", name: "分镜 01" },
        { id: "sht_2", name: "分镜 02" },
        { id: "sht_3", name: "手工分镜 03" },
      ],
      canvas: {
        nodes: [
          { id: "n_img_1", type: "image", data: { assetId: "ast_3" } },
          { id: "n_img_ph", type: "image", data: { label: "镜 2 首帧：特写" } },
          { id: "n_sht_2", type: "shot", data: { shotId: "sht_2" } },
          { id: "n_sht_3", type: "shot", data: { shotId: "sht_3" } },
        ],
        edges: [
          { source: "n_img_ph", target: "n_sht_2", data: { frameRole: "first" } },
          { source: "n_img_1", target: "n_sht_3" },
        ],
      },
    });

    expect(shots.map((s) => [s.key, s.hasImage])).toEqual([
      ["sb:sb_1", true],
      ["sb:sb_2", false],
      ["sht:sht_3", true],
    ]);
  });

  test("expands multi-keyframe shots in chronological order and detects per-role existing images", () => {
    const slots = extractEpisodeShotOptions({
      id: "ep_2",
      name: "Ep 2",
      shots: [
        {
          id: "sht_1",
          name: "镜 1：转身",
          mode: "i2v",
          keyframePrompts: [
            { role: "first", prompt: "背影" },
            { role: "middle", position: 45, prompt: "半转身" },
            { role: "last", prompt: "正面笑" },
          ],
        },
        {
          id: "sht_2",
          name: "镜 2：角色直出",
          mode: "ref2va",
          keyframePrompts: [],
        },
      ],
      canvas: {
        nodes: [
          { id: "n_img_1", type: "image", data: { assetId: "ast_first" } },
          { id: "n_img_2", type: "image", data: { label: "镜 1 中间帧 45%：转身" } },
          { id: "n_img_3", type: "image", data: { label: "镜 1 尾帧：转身" } },
          { id: "n_sht_1", type: "shot", data: { shotId: "sht_1" } },
        ],
        edges: [
          {
            source: "n_img_1",
            target: "n_sht_1",
            data: { frameRole: "first" },
          },
          {
            source: "n_img_2",
            target: "n_sht_1",
            data: { frameRole: "middle", framePosition: 45 },
          },
          {
            source: "n_img_3",
            target: "n_sht_1",
            data: { frameRole: "last" },
          },
        ],
      },
    });

    expect(
      slots.map((s) => ({
        key: s.key,
        frameRole: s.frameRole,
        framePosition: s.framePosition,
        hasImage: s.hasImage,
      })),
    ).toEqual([
      { key: "sht:sht_1", frameRole: "first", framePosition: undefined, hasImage: true },
      { key: "sht:sht_1::middle", frameRole: "middle", framePosition: 45, hasImage: false },
      { key: "sht:sht_1::last", frameRole: "last", framePosition: undefined, hasImage: false },
    ]);
  });

  test("auto-assigns empty shots first, respects overrides, and overflows to canvas", () => {
    const shots = [
      { key: "sb:1", order: 1, label: "镜头 01", hasImage: true },
      { key: "sb:2", order: 2, label: "镜头 02", hasImage: false },
      { key: "sb:3", order: 3, label: "镜头 03", hasImage: false },
    ];

    const skipFilled = computeEpisodeAssignments({
      images: sampleImages,
      selectedIndices: new Set([1, 2, 3]),
      shots,
      strategy: "skip_filled",
      overrides: new Map(),
    });
    expect(skipFilled.get(1)).toBe("sb:2");
    expect(skipFilled.get(2)).toBe("sb:3");
    expect(skipFilled.get(3)).toBe(CANVAS_ONLY_KEY);

    const overwriteFrom = computeEpisodeAssignments({
      images: sampleImages,
      selectedIndices: new Set([1, 2, 3]),
      shots,
      strategy: "overwrite_from",
      startShotKey: "sb:1",
      overrides: new Map([[1, "sb:3"]]),
    });
    expect(overwriteFrom.get(1)).toBe("sb:3");
    expect(overwriteFrom.get(2)).toBe("sb:1");
    expect(overwriteFrom.get(3)).toBe("sb:2");
  });

  test("assigns character slots in 5-image mode (1 avatar + 4 portrait) and 8-image mode (3 real + 1 avatar + 4 portrait + overflow)", () => {
    const tenImages = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((index) => ({
      index,
      originalUrl: `https://example.com/${index}.png`,
      fullResUrl: `https://example.com/${index}.png`,
      alt: "",
    }));

    const roles5 = computeCharacterAssignments({
      images: tenImages,
      selectedIndices: new Set([2, 3, 4, 5, 6]),
    });
    expect(roles5.get(1)).toBeUndefined();
    expect(roles5.get(2)).toBe("avatar");
    expect(roles5.get(3)).toBe("portrait");
    expect(roles5.get(4)).toBe("portrait");
    expect(roles5.get(5)).toBe("portrait");
    expect(roles5.get(6)).toBe("portrait");

    const roles9 = computeCharacterAssignments({
      images: tenImages,
      selectedIndices: new Set([2, 3, 4, 5, 6, 7, 8, 9, 10]),
    });
    expect(roles9.get(2)).toBe("real");
    expect(roles9.get(3)).toBe("real");
    expect(roles9.get(4)).toBe("real");
    expect(roles9.get(5)).toBe("avatar");
    expect(roles9.get(6)).toBe("portrait");
    expect(roles9.get(7)).toBe("portrait");
    expect(roles9.get(8)).toBe("portrait");
    expect(roles9.get(9)).toBe("portrait");
    expect(roles9.get(10)).toBe("overflow");
  });

  test("buildUploadPlan maps 5 or 8 selected images in character mode with replace on first item per kind", () => {
    const basePrefs = {
      apiUrl: DEFAULT_STORYLOOM_API_URL,
      topTab: "capture" as const,
      targetMode: "character" as const,
      characterId: "chr_1",
      projectId: "",
      episodeId: "",
      fillStrategy: "overwrite_from" as const,
      startShotKey: "",
    };

    const fiveImages = [2, 3, 4, 5, 6].map((index) => ({
      index,
      originalUrl: `https://example.com/${index}.png`,
      fullResUrl: `https://example.com/${index}.png`,
      alt: "",
    }));
    const plan5 = buildUploadPlan({
      selected: fiveImages,
      prefs: basePrefs,
      episodeShots: [],
      episodeMap: new Map(),
    });
    expect(plan5).toHaveLength(CHARACTER_FIXED_IMAGE_COUNT);
    expect(
      plan5.map((p) =>
        p.target.mode === "character" ? `${p.target.kind}:${Boolean(p.target.replace)}` : "",
      ),
    ).toEqual([
      "avatar:true",
      "portrait:true",
      "portrait:false",
      "portrait:false",
      "portrait:false",
    ]);

    const eightImages = [1, 2, 3, 4, 5, 6, 7, 8].map((index) => ({
      index,
      originalUrl: `https://example.com/${index}.png`,
      fullResUrl: `https://example.com/${index}.png`,
      alt: "",
    }));
    const plan8 = buildUploadPlan({
      selected: eightImages,
      prefs: basePrefs,
      episodeShots: [],
      episodeMap: new Map(),
    });
    expect(plan8).toHaveLength(8);
    expect(
      plan8.map((p) =>
        p.target.mode === "character" ? `${p.target.kind}:${Boolean(p.target.replace)}` : "",
      ),
    ).toEqual([
      "real:true",
      "real:false",
      "real:false",
      "avatar:true",
      "portrait:true",
      "portrait:false",
      "portrait:false",
      "portrait:false",
    ]);
  });
});

describe("Storyloom API client and batch upload", () => {
  test("normalizes API URLs with safe fallback", () => {
    expect(normalizeApiUrl("http://127.0.0.1:17321///")).toBe("http://127.0.0.1:17321");
    expect(normalizeApiUrl("  ")).toBe(DEFAULT_STORYLOOM_API_URL);
    expect(normalizeApiUrl("javascript:alert(1)")).toBe(DEFAULT_STORYLOOM_API_URL);
  });

  test("uploads selected images sequentially with mixed character kinds and shot targets", async () => {
    const requests: Array<{
      url: string;
      method: string;
      kind?: string;
      label?: string;
      storyboardShotId?: string;
      shotId?: string;
    }> = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const form = init?.body as FormData | undefined;
      requests.push({
        url,
        method: init?.method ?? "GET",
        kind: form?.get("kind")?.toString(),
        label: form?.get("label")?.toString(),
        storyboardShotId: form?.get("storyboardShotId")?.toString(),
        shotId: form?.get("shotId")?.toString(),
      });
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }) as typeof fetch;

    const client = new StoryloomClient("http://127.0.0.1:17321", mockFetch);
    const images = [
      { index: 1, originalUrl: "https://example.com/1.png", fullResUrl: "https://example.com/1.png", alt: "" },
      { index: 3, originalUrl: "https://example.com/3.png", fullResUrl: "https://example.com/3.png", alt: "" },
    ];

    const charRes = await uploadImagesBatch({
      items: [
        { image: images[0]!, target: { mode: "character", characterId: "chr_1", kind: "avatar" } },
        { image: images[1]!, target: { mode: "character", characterId: "chr_1", kind: "portrait" } },
      ],
      totalInChat: 3,
      tabId: 1,
      client,
      fetchImage: async (img) => ({
        bytes: new Uint8Array([img.index]),
        contentType: "image/png",
        usedUrl: img.fullResUrl,
      }),
    });
    expect(charRes.uploaded).toBe(2);
    expect(charRes.failures).toEqual([]);
    expect(requests.map((r) => [r.url, r.kind, r.label])).toEqual([
      ["http://127.0.0.1:17321/api/characters/chr_1/images", "avatar", "Gemini #01"],
      ["http://127.0.0.1:17321/api/characters/chr_1/images", "portrait", "Gemini #03"],
    ]);

    requests.length = 0;
    const epRes = await uploadImagesBatch({
      items: [
        {
          image: images[0]!,
          target: { mode: "episode", episodeId: "ep_1", storyboardShotId: "sb_1", shotId: "sht_1" },
        },
        {
          image: images[1]!,
          target: { mode: "episode", episodeId: "ep_1" },
        },
      ],
      totalInChat: 3,
      tabId: 1,
      client,
      fetchImage: async () => ({
        bytes: new Uint8Array([1]),
        contentType: "image/webp",
        usedUrl: "https://example.com/1.webp",
      }),
    });
    expect(epRes.uploaded).toBe(2);
    expect(requests).toEqual([
      {
        url: "http://127.0.0.1:17321/api/episodes/ep_1/canvas/images",
        method: "POST",
        kind: undefined,
        label: "Gemini #01",
        storyboardShotId: "sb_1",
        shotId: "sht_1",
      },
      {
        url: "http://127.0.0.1:17321/api/episodes/ep_1/canvas/images",
        method: "POST",
        kind: undefined,
        label: "Gemini #03",
        storyboardShotId: undefined,
        shotId: undefined,
      },
    ]);
  });
});

describe("selection & assignment UI helpers", () => {
  test("toggleSelectionWithRange toggles single items and Shift ranges", () => {
    const ordered = [1, 2, 3, 4, 5];
    const afterSingle = toggleSelectionWithRange({
      orderedIndices: ordered,
      selected: new Set([1, 2, 3, 4, 5]),
      targetIndex: 2,
      anchorIndex: null,
      shiftKey: false,
    });
    expect([...afterSingle]).toEqual([1, 3, 4, 5]);

    const afterRangeDeselect = toggleSelectionWithRange({
      orderedIndices: ordered,
      selected: afterSingle,
      targetIndex: 4,
      anchorIndex: 2,
      shiftKey: true,
    });
    expect([...afterRangeDeselect]).toEqual([1, 5]);

    const afterRangeSelect = toggleSelectionWithRange({
      orderedIndices: ordered,
      selected: new Set([1]),
      targetIndex: 4,
      anchorIndex: 2,
      shiftKey: true,
    });
    expect([...afterRangeSelect].sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
  });

  test("invertSelection flips selected indices", () => {
    const inverted = invertSelection([1, 2, 3, 4], new Set([1, 3]));
    expect([...inverted]).toEqual([2, 4]);
  });

  test("selectLastIndices keeps all when <= limit and trims to last N when > limit", () => {
    expect([...selectLastIndices([1, 2, 3], 5)]).toEqual([1, 2, 3]);
    expect([...selectLastIndices([1, 2, 3, 4, 5], 5)]).toEqual([1, 2, 3, 4, 5]);
    expect([...selectLastIndices([1, 2, 3, 4, 5, 6, 7], 5)]).toEqual([3, 4, 5, 6, 7]);
  });

  test("getAssignmentTone distinguishes empty shot, overwrite shot, and canvas-only", () => {
    const shots = [
      { key: "sb:1", order: 1, label: "镜头 01", hasImage: false },
      { key: "sb:2", order: 2, label: "镜头 02", hasImage: true },
    ];
    expect(getAssignmentTone({ value: "sb:1", shots })).toBe("shot");
    expect(getAssignmentTone({ value: "sb:2", shots })).toBe("overwrite");
    expect(getAssignmentTone({ value: CANVAS_ONLY_KEY, shots })).toBe("canvas");
  });

  test("buildThumbTargetOptions builds compact labels for 4-column grid", () => {
    const shots = [
      { key: "sb:1", order: 1, label: "镜头 01", hasImage: false },
      { key: "sb:2", order: 2, label: "镜头 02", hasImage: true },
    ];
    expect(buildThumbTargetOptions({ shots })).toEqual([
      { value: "sb:1", label: "镜 01" },
      { value: "sb:2", label: "镜 02 · 覆盖" },
      { value: CANVAS_ONLY_KEY, label: "仅画布" },
    ]);
  });

  test("findOverwrittenCharacterImageParts summarizes existing images for target kinds", () => {
    const character = {
      id: "chr_1",
      name: "小林",
      images: [
        { id: "1", kind: "real" },
        { id: "2", kind: "real" },
        { id: "3", kind: "avatar" },
        { id: "4", kind: "portrait" },
      ],
    };
    expect(
      findOverwrittenCharacterImageParts(character, ["real", "avatar", "portrait"]),
    ).toEqual(["2 张真实照", "1 张头像", "1 张定妆照"]);
    expect(
      findOverwrittenCharacterImageParts(character, ["avatar", "portrait"]),
    ).toEqual(["1 张头像", "1 张定妆照"]);
    expect(
      findOverwrittenCharacterImageParts({ id: "chr_2", name: "新角色", images: [] }, [
        "real",
        "avatar",
        "portrait",
      ]),
    ).toEqual([]);
  });

  test("partitions characters into project cast first and remaining global characters second", () => {
    const all = [
      { id: "c1", name: "林晓" },
      { id: "c2", name: "阿强" },
      { id: "c3", name: "橘猫" },
    ];
    const result = partitionCharactersForProject(all, {
      cast: [{ characterId: "c3" }, { characterId: "c1" }, { characterId: "missing" }],
    });
    expect(result.projectCharacters.map((c) => c.id)).toEqual(["c3", "c1"]);
    expect(result.otherCharacters.map((c) => c.id)).toEqual(["c2"]);

    const emptyProject = partitionCharactersForProject(all, { cast: [] });
    expect(emptyProject.projectCharacters).toEqual([]);
    expect(emptyProject.otherCharacters.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
  });
});

describe("Gemini selector health check", () => {
  test("reports healthy when both editor and composer container match", () => {
    const health = checkGeminiSelectorsHealth({
      querySelector: (selector) =>
        selector === "rich-textarea [contenteditable='true']" ||
        selector === "input-area-v2"
          ? {}
          : null,
    });
    expect(health.ok).toBe(true);
    expect(health.editorFound).toBe(true);
    expect(health.composerAreaFound).toBe(true);
    expect(health.warnings).toEqual([]);
  });

  test("warns when Gemini editor selector is missing", () => {
    const health = checkGeminiSelectorsHealth({
      querySelector: () => null,
    });
    expect(health.ok).toBe(false);
    expect(health.editorFound).toBe(false);
    expect(health.warnings.length).toBeGreaterThan(0);
  });
});
