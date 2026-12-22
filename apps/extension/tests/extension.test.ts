import { describe, expect, test } from "bun:test";
import { unzipSync } from "fflate";
import { downloadImagesBatch, fetchSingleImage } from "../src/lib/downloader.ts";
import {
  extractGeminiModelImages,
  type DocumentLike,
  type ImageElementLike,
} from "../src/lib/extractor.ts";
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
