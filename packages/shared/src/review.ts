import { z } from "zod";

export const ShotReviewStatusSchema = z.enum([
  "unreviewed",
  "ok",
  "needs_rerun",
  "pending",
]);
export type ShotReviewStatus = z.infer<typeof ShotReviewStatusSchema>;

export const SHOT_REVIEW_STATUS_LABELS: Record<ShotReviewStatus, string> = {
  unreviewed: "未审",
  ok: "OK",
  needs_rerun: "待重跑",
  pending: "待定",
};

export const EnqueueFilterSchema = z.enum([
  "all",
  "needs_rerun",
  "needs_rerun_and_pending",
  "unrendered",
  "not_ok",
]);
export type EnqueueFilter = z.infer<typeof EnqueueFilterSchema>;

export const ENQUEUE_FILTER_LABELS: Record<EnqueueFilter, string> = {
  all: "全集所有镜头",
  needs_rerun: "仅「待重跑」镜头",
  needs_rerun_and_pending: "「待重跑 + 待定」镜头",
  unrendered: "仅未出片镜头",
  not_ok: "全部未 OK 镜头（跳过已 OK）",
};

export interface ReviewGenerationLike {
  id: string;
  status: string;
  assetUrl?: string | null;
  assetId?: string | null;
  discardedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
}

export function isGenerationDiscarded(
  gen: Pick<ReviewGenerationLike, "discardedAt"> | null | undefined
): boolean {
  return Boolean(gen?.discardedAt);
}

/** Sort oldest -> newest and keep only non-discarded generations. */
export function getActiveGenerations<T extends ReviewGenerationLike>(
  generations: ReadonlyArray<T> | undefined
): T[] {
  return [...(generations ?? [])]
    .filter((g) => !isGenerationDiscarded(g))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * True when a previously reviewed shot (`reviewStatus !== 'unreviewed'`) has a
 * non-discarded completed render finished strictly after `reviewUpdatedAt`.
 */
export function hasNewVersionToReview(
  shot: {
    reviewStatus?: ShotReviewStatus | string | null;
    reviewUpdatedAt?: string | null;
  },
  generations: ReadonlyArray<ReviewGenerationLike> | undefined
): boolean {
  const status = shot.reviewStatus ?? "unreviewed";
  if (status === "unreviewed" || !shot.reviewUpdatedAt) return false;
  const reviewedAtMs = Date.parse(shot.reviewUpdatedAt);
  if (!Number.isFinite(reviewedAtMs)) return false;

  for (const gen of generations ?? []) {
    if (gen.status !== "done" || isGenerationDiscarded(gen)) continue;
    const finishedIso = gen.completedAt ?? gen.createdAt;
    const finishedMs = Date.parse(finishedIso);
    if (Number.isFinite(finishedMs) && finishedMs > reviewedAtMs) {
      return true;
    }
  }
  return false;
}

/**
 * Pick the effective generation for display/stitch:
 * 1. Explicit `activeVersionId` if present and not discarded.
 * 2. Latest non-discarded `done` generation (when `preferDone` is true).
 * 3. Latest non-discarded generation overall.
 */
export function pickEffectiveGeneration<T extends ReviewGenerationLike>(
  generations: ReadonlyArray<T> | undefined,
  activeVersionId?: string | null,
  options?: { preferDone?: boolean }
): T | undefined {
  const active = getActiveGenerations(generations);
  if (active.length === 0) return undefined;
  if (activeVersionId) {
    const found = active.find((g) => g.id === activeVersionId);
    if (found && (!options?.preferDone || found.status === "done")) {
      return found;
    }
  }
  if (options?.preferDone) {
    const done = active.filter((g) => g.status === "done");
    if (done.length > 0) return done[done.length - 1];
  }
  return active[active.length - 1];
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
