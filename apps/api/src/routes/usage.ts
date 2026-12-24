import {
  TextModelCallActionSchema,
  TextModelCallStatusSchema,
  TextModelProviderSchema,
  UsageProviderFilterSchema,
  UsageRangeSchema,
  type TextModelCallItem,
  type UsageProviderFilter,
  type UsageRange,
  type UsageResponse,
  type UsageSummary,
  type UsageTimelineBucket,
} from "@storyloom/shared";
import { and, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import type { AppDb } from "../db";
import { textModelCalls } from "../db/schema";
import { createColabUsageRoutes } from "./colabUsage";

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

function resolveRangeStart(range: UsageRange, now: Date): Date | null {
  const todayStart = startOfLocalDay(now);
  if (range === "today") return todayStart;
  if (range === "7d") return addLocalDays(todayStart, -6);
  if (range === "30d") return addLocalDays(todayStart, -29);
  return null;
}

function createEmptyBucket(bucket: string, label: string): UsageTimelineBucket {
  return {
    bucket,
    label,
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    costCny: 0,
  };
}

function buildTimeline(
  rows: Array<{
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    estimatedCostCny: number | null;
    createdAt: string;
  }>,
  range: UsageRange,
  now: Date
): { granularity: "hour" | "day"; timeline: UsageTimelineBucket[] } {
  const granularity: "hour" | "day" = range === "today" ? "hour" : "day";
  const bucketMap = new Map<string, UsageTimelineBucket>();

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
    // range === "all": span from earliest row's local day to today (or just today if empty)
    const todayStart = startOfLocalDay(now);
    let earliest = todayStart;
    for (const row of rows) {
      const parsed = new Date(row.createdAt);
      if (Number.isNaN(parsed.getTime())) continue;
      const day = startOfLocalDay(parsed);
      if (day.getTime() < earliest.getTime()) {
        earliest = day;
      }
    }
    const maxSpanDays = 90;
    const minStart = addLocalDays(todayStart, -(maxSpanDays - 1));
    if (earliest.getTime() < minStart.getTime()) {
      earliest = minStart;
    }
    for (
      let cursor = earliest;
      cursor.getTime() <= todayStart.getTime();
      cursor = addLocalDays(cursor, 1)
    ) {
      const key = localDayKey(cursor);
      bucketMap.set(key, createEmptyBucket(key, localDayLabel(cursor)));
    }
  }

  for (const row of rows) {
    const parsed = new Date(row.createdAt);
    if (Number.isNaN(parsed.getTime())) continue;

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
    bucket.calls += 1;
    bucket.inputTokens += row.inputTokens;
    bucket.outputTokens += row.outputTokens;
    bucket.cachedTokens += row.cachedTokens;
    if (typeof row.estimatedCostCny === "number") {
      bucket.costCny = Number((bucket.costCny + row.estimatedCostCny).toFixed(6));
    }
  }

  const timeline = Array.from(bucketMap.values()).sort((a, b) =>
    a.bucket.localeCompare(b.bucket)
  );
  return { granularity, timeline };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return parsed;
}

export function createUsageRoutes(db: AppDb) {
  const app = new Hono();
  app.route("/colab", createColabUsageRoutes(db));

  app.get("/", (c) => {
    const rangeParsed = UsageRangeSchema.safeParse(c.req.query("range") ?? "7d");
    const range: UsageRange = rangeParsed.success ? rangeParsed.data : "7d";

    const providerParsed = UsageProviderFilterSchema.safeParse(
      c.req.query("provider") ?? "all"
    );
    const provider: UsageProviderFilter = providerParsed.success
      ? providerParsed.data
      : "all";

    const pageSize = Math.min(
      100,
      parsePositiveInt(c.req.query("pageSize"), 20)
    );
    const requestedPage = parsePositiveInt(c.req.query("page"), 1);

    const now = new Date();
    const startDate = resolveRangeStart(range, now);

    const conditions: SQL[] = [];
    if (startDate) {
      conditions.push(gte(textModelCalls.createdAt, startDate.toISOString()));
    }
    if (provider !== "all") {
      conditions.push(eq(textModelCalls.provider, provider));
    }

    const whereClause =
      conditions.length === 0
        ? undefined
        : conditions.length === 1
          ? conditions[0]
          : and(...conditions);

    const rows = db
      .select()
      .from(textModelCalls)
      .where(whereClause)
      .orderBy(desc(textModelCalls.createdAt), desc(sql`rowid`))
      .all();

    const summary: UsageSummary = {
      totalCalls: rows.length,
      successCalls: 0,
      errorCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      totalCostCny: 0,
      unpricedCalls: 0,
    };

    for (const row of rows) {
      if (row.status === "error") {
        summary.errorCalls += 1;
      } else {
        summary.successCalls += 1;
      }
      summary.inputTokens += row.inputTokens;
      summary.outputTokens += row.outputTokens;
      summary.cachedTokens += row.cachedTokens;
      if (typeof row.estimatedCostCny === "number") {
        summary.totalCostCny += row.estimatedCostCny;
      } else {
        summary.unpricedCalls += 1;
      }
    }
    summary.totalCostCny = Number(summary.totalCostCny.toFixed(6));

    const { granularity, timeline } = buildTimeline(rows, range, now);

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;

    const items: TextModelCallItem[] = rows
      .slice(offset, offset + pageSize)
      .map((row) => ({
        id: row.id,
        provider: TextModelProviderSchema.catch("deepseek").parse(row.provider),
        model: row.model,
        action: TextModelCallActionSchema.catch("unknown").parse(row.action),
        status: TextModelCallStatusSchema.catch("success").parse(row.status),
        error: row.error ?? null,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        cachedTokens: row.cachedTokens,
        estimatedCostCny: row.estimatedCostCny ?? null,
        durationMs: row.durationMs,
        createdAt: row.createdAt,
      }));

    const payload: UsageResponse = {
      range,
      provider,
      granularity,
      summary,
      timeline,
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
      },
    };

    return c.json(payload);
  });

  return app;
}
