import type { ColabUsageTimelineBucket, UsageRange } from "@storyloom/shared";

export const round = (n: number, digits = 2) => Number(n.toFixed(digits));

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function localDayLabel(date: Date): string {
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addLocalDays(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
}

export function resolveRangeStart(range: UsageRange, now: Date): Date | null {
  const todayStart = startOfLocalDay(now);
  if (range === "today") return todayStart;
  if (range === "7d") return addLocalDays(todayStart, -6);
  if (range === "30d") return addLocalDays(todayStart, -29);
  return null;
}

function createEmptyBucket(
  bucket: string,
  label: string
): ColabUsageTimelineBucket {
  return {
    bucket,
    label,
    shots: 0,
    doneShots: 0,
    failedShots: 0,
    sessions: 0,
    estimatedShotCu: 0,
    sessionCuUsed: 0,
    totalRenderSec: 0,
  };
}

export function buildTimeline(
  shotRows: Array<{
    endedAt: string;
    status: string;
    estimatedCu: number | null;
    renderSec: number | null;
    totalSec: number | null;
  }>,
  sessionRows: Array<{ createdAt: string; cuUsed: number }>,
  range: UsageRange,
  now: Date
): { granularity: "hour" | "day"; timeline: ColabUsageTimelineBucket[] } {
  const granularity: "hour" | "day" = range === "today" ? "hour" : "day";
  const bucketMap = new Map<string, ColabUsageTimelineBucket>();

  if (granularity === "hour") {
    const dayPrefix = localDayKey(now);
    for (let h = 0; h < 24; h++) {
      const hourStr = pad2(h);
      const key = `${dayPrefix} ${hourStr}`;
      bucketMap.set(key, createEmptyBucket(key, `${hourStr}:00`));
    }
  } else if (range === "7d" || range === "30d") {
    const days = range === "7d" ? 7 : 30;
    const start = addLocalDays(startOfLocalDay(now), -(days - 1));
    for (let i = 0; i < days; i++) {
      const d = addLocalDays(start, i);
      const key = localDayKey(d);
      bucketMap.set(key, createEmptyBucket(key, localDayLabel(d)));
    }
  } else {
    const todayStart = startOfLocalDay(now);
    let earliest = todayStart;
    const dates = [
      ...shotRows.map((r) => r.endedAt),
      ...sessionRows.map((r) => r.createdAt),
    ];
    for (const iso of dates) {
      const parsed = new Date(iso);
      if (Number.isNaN(parsed.getTime())) continue;
      const day = startOfLocalDay(parsed);
      if (day.getTime() < earliest.getTime()) earliest = day;
    }
    const minStart = addLocalDays(todayStart, -89);
    if (earliest.getTime() < minStart.getTime()) earliest = minStart;
    for (
      let cursor = earliest;
      cursor.getTime() <= todayStart.getTime();
      cursor = addLocalDays(cursor, 1)
    ) {
      const key = localDayKey(cursor);
      bucketMap.set(key, createEmptyBucket(key, localDayLabel(cursor)));
    }
  }

  const getBucket = (iso: string): ColabUsageTimelineBucket | null => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return null;
    const key =
      granularity === "hour"
        ? `${localDayKey(parsed)} ${pad2(parsed.getHours())}`
        : localDayKey(parsed);
    let bucket = bucketMap.get(key);
    if (!bucket) {
      const label =
        granularity === "hour"
          ? `${pad2(parsed.getHours())}:00`
          : localDayLabel(parsed);
      bucket = createEmptyBucket(key, label);
      bucketMap.set(key, bucket);
    }
    return bucket;
  };

  for (const row of shotRows) {
    const bucket = getBucket(row.endedAt);
    if (!bucket) continue;
    bucket.shots += 1;
    if (row.status === "done") bucket.doneShots += 1;
    if (row.status === "failed") bucket.failedShots += 1;
    if (typeof row.estimatedCu === "number") {
      bucket.estimatedShotCu = round(
        bucket.estimatedShotCu + row.estimatedCu,
        4
      );
    }
    const sec = row.renderSec ?? row.totalSec;
    if (typeof sec === "number" && sec > 0) {
      bucket.totalRenderSec = round(bucket.totalRenderSec + sec, 1);
    }
  }

  for (const row of sessionRows) {
    const bucket = getBucket(row.createdAt);
    if (!bucket) continue;
    bucket.sessions += 1;
    if (typeof row.cuUsed === "number" && row.cuUsed > 0) {
      bucket.sessionCuUsed = round(bucket.sessionCuUsed + row.cuUsed, 4);
    }
  }

  const timeline = Array.from(bucketMap.values()).sort((a, b) =>
    a.bucket.localeCompare(b.bucket)
  );
  return { granularity, timeline };
}

