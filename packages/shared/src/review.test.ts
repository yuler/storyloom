import { describe, expect, it } from "bun:test";
import {
  formatBytesCompact,
  getActiveGenerations,
  hasNewVersionToReview,
  isGenerationDiscarded,
  pickEffectiveGeneration,
} from "./review";

describe("review helpers", () => {
  it("filters out discarded generations and sorts oldest first", () => {
    const gens = [
      { id: "g2", status: "done", createdAt: "2026-01-02T00:00:00Z", discardedAt: null },
      { id: "g1", status: "done", createdAt: "2026-01-01T00:00:00Z", discardedAt: "2026-01-03T00:00:00Z" },
      { id: "g3", status: "done", createdAt: "2026-01-03T00:00:00Z", discardedAt: null },
    ];
    expect(isGenerationDiscarded(gens[1])).toBe(true);
    expect(getActiveGenerations(gens).map((g) => g.id)).toEqual(["g2", "g3"]);
  });

  it("detects new version to review only for reviewed shots with newer non-discarded done renders", () => {
    const gens = [
      {
        id: "g1",
        status: "done",
        createdAt: "2026-01-01T10:00:00Z",
        completedAt: "2026-01-01T10:02:00Z",
        discardedAt: null,
      },
      {
        id: "g2",
        status: "done",
        createdAt: "2026-01-01T10:05:00Z",
        completedAt: "2026-01-01T10:08:00Z",
        discardedAt: null,
      },
    ];

    expect(
      hasNewVersionToReview(
        { reviewStatus: "unreviewed", reviewUpdatedAt: "2026-01-01T10:03:00Z" },
        gens
      )
    ).toBe(false);

    expect(
      hasNewVersionToReview(
        { reviewStatus: "needs_rerun", reviewUpdatedAt: "2026-01-01T10:06:00Z" },
        gens
      )
    ).toBe(true);

    expect(
      hasNewVersionToReview(
        { reviewStatus: "needs_rerun", reviewUpdatedAt: "2026-01-01T10:09:00Z" },
        gens
      )
    ).toBe(false);

    // Discarded newer render does not trigger badge
    expect(
      hasNewVersionToReview(
        { reviewStatus: "needs_rerun", reviewUpdatedAt: "2026-01-01T10:06:00Z" },
        [
          gens[0],
          { ...gens[1], discardedAt: "2026-01-01T10:10:00Z" },
        ]
      )
    ).toBe(false);
  });

  it("picks effective generation ignoring discarded activeVersionId", () => {
    const gens = [
      { id: "g1", status: "done", createdAt: "2026-01-01T00:00:00Z", discardedAt: "2026-01-02T00:00:00Z" },
      { id: "g2", status: "done", createdAt: "2026-01-02T00:00:00Z", discardedAt: null },
      { id: "g3", status: "queued", createdAt: "2026-01-03T00:00:00Z", discardedAt: null },
    ];
    expect(pickEffectiveGeneration(gens, "g1")?.id).toBe("g3");
    expect(pickEffectiveGeneration(gens, "g1", { preferDone: true })?.id).toBe("g2");
    expect(pickEffectiveGeneration(gens, "g2")?.id).toBe("g2");
  });

  it("formats byte sizes compactly", () => {
    expect(formatBytesCompact(0)).toBe("0 B");
    expect(formatBytesCompact(512)).toBe("512 B");
    expect(formatBytesCompact(1536)).toBe("1.5 KB");
    expect(formatBytesCompact(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
