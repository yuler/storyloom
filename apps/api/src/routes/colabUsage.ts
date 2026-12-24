import {
  ColabFailureStageSchema,
  ColabShotStatusFilterSchema,
  ColabShotStatusSchema,
  ColabStopReasonSchema,
  ColabUsageViewSchema,
  UsageRangeSchema,
  type ColabBenchmarkRow,
  type ColabSessionRunItem,
  type ColabShotRunItem,
  type ColabUsageResponse,
  type ColabUsageSummary,
  type UsageRange,
} from "@storyloom/shared";
import { desc, gte, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { AppDb } from "../db";
import { colabShotRuns, runs } from "../db/schema";
import {
  buildProjectOptions,
  computeRunShares,
  isScoped,
  matchesScope,
  parseScopeFilter,
} from "../lib/colabUsageScope";
import {
  buildTimeline,
  resolveRangeStart,
  round,
} from "../lib/colabUsageTimeline";

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return parsed;
}

function average(values: number[], digits = 1): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return round(sum / values.length, digits);
}

function sessionWallSec(createdAt: string, endedAt: string | null): number | null {
  if (!endedAt) return null;
  const start = Date.parse(createdAt);
  const end = Date.parse(endedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return round((end - start) / 1000, 1);
}

export function createColabUsageRoutes(db: AppDb) {
  const app = new Hono();

  app.get("/", (c) => {
    const rangeParsed = UsageRangeSchema.safeParse(c.req.query("range") ?? "7d");
    const range: UsageRange = rangeParsed.success ? rangeParsed.data : "7d";

    const viewParsed = ColabUsageViewSchema.safeParse(
      c.req.query("view") ?? "shots"
    );
    const view = viewParsed.success ? viewParsed.data : "shots";

    const gpuFilter = (c.req.query("gpu") ?? "all").trim() || "all";
    const modeFilter = (c.req.query("mode") ?? "all").trim() || "all";
    const statusParsed = ColabShotStatusFilterSchema.safeParse(
      c.req.query("status") ?? "all"
    );
    const statusFilter = statusParsed.success ? statusParsed.data : "all";
    const accountFilter = (c.req.query("account") ?? "all").trim() || "all";
    const projectFilter = parseScopeFilter(c.req.query("project"));
    // Episode only narrows a concrete project.
    const episodeFilter =
      projectFilter === "all" || projectFilter === "none"
        ? "all"
        : parseScopeFilter(c.req.query("episode"));
    const scoped = isScoped(projectFilter);

    const pageSize = Math.min(
      100,
      parsePositiveInt(c.req.query("pageSize"), 20)
    );
    const requestedPage = parsePositiveInt(c.req.query("page"), 1);

    const now = new Date();
    const startDate = resolveRangeStart(range, now);
    const startIso = startDate ? startDate.toISOString() : null;

    const allRangeShots = db
      .select()
      .from(colabShotRuns)
      .where(startIso ? gte(colabShotRuns.endedAt, startIso) : undefined)
      .orderBy(desc(colabShotRuns.endedAt), desc(sql`rowid`))
      .all();

    const allRangeSessions = db
      .select()
      .from(runs)
      .where(startIso ? gte(runs.createdAt, startIso) : undefined)
      .orderBy(desc(runs.createdAt), desc(sql`rowid`))
      .all();

    // Available filter options across the selected time range
    const gpuSet = new Set<string>();
    const modeSet = new Set<string>();
    const accountSet = new Set<string>();
    for (const r of allRangeShots) {
      if (r.gpu) gpuSet.add(r.gpu);
      if (r.mode) modeSet.add(r.mode);
      if (r.colabUser) accountSet.add(r.colabUser);
    }
    for (const r of allRangeSessions) {
      if (r.gpu) gpuSet.add(r.gpu);
      if (r.colabUser) accountSet.add(r.colabUser);
    }
    const projectOptions = buildProjectOptions(allRangeShots);

    // Apply local filters
    const filteredShots = allRangeShots.filter((r) => {
      if (gpuFilter !== "all" && (r.gpu ?? "") !== gpuFilter) return false;
      if (modeFilter !== "all" && r.mode !== modeFilter) return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (accountFilter !== "all" && (r.colabUser ?? "") !== accountFilter)
        return false;
      if (!matchesScope(r, projectFilter, episodeFilter)) return false;
      return true;
    });

    // Session share of the selected project/episode (null when unscoped).
    const runShares = scoped
      ? computeRunShares(allRangeShots, projectFilter, episodeFilter)
      : null;

    const filteredSessions = allRangeSessions.filter((r) => {
      if (gpuFilter !== "all" && (r.gpu ?? "") !== gpuFilter) return false;
      if (accountFilter !== "all" && (r.colabUser ?? "") !== accountFilter)
        return false;
      if (runShares && !runShares.has(r.id)) return false;
      return true;
    });

    // Aggregate per-session shot stats from all range shots (for session rows & overhead)
    const shotsByRun = new Map<
      string,
      {
        count: number;
        done: number;
        failed: number;
        renderSec: number;
        estimatedCu: number;
      }
    >();
    for (const s of allRangeShots) {
      if (!s.runId) continue;
      let agg = shotsByRun.get(s.runId);
      if (!agg) {
        agg = { count: 0, done: 0, failed: 0, renderSec: 0, estimatedCu: 0 };
        shotsByRun.set(s.runId, agg);
      }
      agg.count += 1;
      if (s.status === "done") agg.done += 1;
      if (s.status === "failed") agg.failed += 1;
      const activeSec = s.renderSec ?? s.totalSec;
      if (typeof activeSec === "number" && activeSec > 0) {
        agg.renderSec += activeSec;
      }
      if (typeof s.estimatedCu === "number" && s.estimatedCu > 0) {
        agg.estimatedCu += s.estimatedCu;
      }
    }

    // Summary KPIs
    let doneShots = 0;
    let failedShots = 0;
    let skippedShots = 0;
    let totalEstimatedShotCu = 0;
    const renderSecs: number[] = [];
    const downloadSecs: number[] = [];
    const totalSecs: number[] = [];
    const shotCus: number[] = [];

    for (const s of filteredShots) {
      if (s.status === "done") {
        doneShots += 1;
        if (typeof s.renderSec === "number") renderSecs.push(s.renderSec);
        if (typeof s.downloadSec === "number") downloadSecs.push(s.downloadSec);
        if (typeof s.totalSec === "number") totalSecs.push(s.totalSec);
        if (typeof s.estimatedCu === "number") shotCus.push(s.estimatedCu);
      } else if (s.status === "failed") {
        failedShots += 1;
      } else {
        skippedShots += 1;
      }
      if (typeof s.estimatedCu === "number") {
        totalEstimatedShotCu += s.estimatedCu;
      }
    }

    let totalSessionCuUsed = 0;
    let ovRenderSec = 0;
    let ovSetupSec = 0;
    let ovIdleSec = 0;
    let ovTotalWallSec = 0;
    let ovEstimatedRenderCu = 0;

    for (const sess of filteredSessions) {
      const runShots = shotsByRun.get(sess.id);
      const runShare = runShares?.get(sess.id);
      // Unscoped: whole session. Scoped: apportioned by the run share.
      const share = runShare ? runShare.share : 1;
      const cuUsed = Math.max(0, sess.cuUsed ?? 0) * share;
      const rSec = runShare ? runShare.renderSec : (runShots?.renderSec ?? 0);
      const sSec = ((sess.allocateSec ?? 0) + (sess.setupSec ?? 0)) * share;
      const iSec = (sess.idleSec ?? 0) * share;
      const wall = sessionWallSec(sess.createdAt, sess.endedAt);
      const effectiveWall = Math.max((wall ?? 0) * share, rSec + sSec + iSec);
      totalSessionCuUsed += cuUsed;
      ovRenderSec += rSec;
      ovSetupSec += sSec;
      ovIdleSec += iSec;
      ovTotalWallSec += effectiveWall;
      ovEstimatedRenderCu += runShare
        ? runShare.estimatedCu
        : (runShots?.estimatedCu ?? 0);
    }

    const ovOtherSec = Math.max(
      0,
      ovTotalWallSec - ovRenderSec - ovSetupSec - ovIdleSec
    );
    const pct = (part: number) =>
      ovTotalWallSec > 0 ? round((part / ovTotalWallSec) * 100, 1) : null;

    const attemptedShots = doneShots + failedShots;
    const summary: ColabUsageSummary = {
      totalShots: filteredShots.length,
      doneShots,
      failedShots,
      skippedShots,
      successRate:
        attemptedShots > 0 ? round((doneShots / attemptedShots) * 100, 1) : null,
      totalSessions: filteredSessions.length,
      totalSessionCuUsed: round(totalSessionCuUsed, 4),
      totalEstimatedShotCu: round(totalEstimatedShotCu, 4),
      avgRenderSec: average(renderSecs, 1),
      avgDownloadSec: average(downloadSecs, 1),
      avgTotalSec: average(totalSecs, 1),
      avgEstimatedShotCu: average(shotCus, 4),
      overhead: {
        renderSec: round(ovRenderSec, 1),
        setupSec: round(ovSetupSec, 1),
        idleSec: round(ovIdleSec, 1),
        otherSec: round(ovOtherSec, 1),
        totalWallSec: round(ovTotalWallSec, 1),
        renderPct: pct(ovRenderSec),
        setupPct: pct(ovSetupSec),
        idlePct: pct(ovIdleSec),
        estimatedRenderCu: round(ovEstimatedRenderCu, 4),
        estimatedOverheadCu: round(
          Math.max(0, totalSessionCuUsed - ovEstimatedRenderCu),
          4
        ),
      },
    };

    // GPU x Mode benchmarks
    const benchmarkMap = new Map<
      string,
      {
        gpu: string;
        mode: string;
        totalShots: number;
        doneShots: number;
        failedShots: number;
        renderSecs: number[];
        downloadSecs: number[];
        totalSecs: number[];
        cus: number[];
      }
    >();
    for (const s of filteredShots) {
      const gpuKey = s.gpu || "未知 GPU";
      const key = `${gpuKey}::${s.mode}`;
      let entry = benchmarkMap.get(key);
      if (!entry) {
        entry = {
          gpu: gpuKey,
          mode: s.mode,
          totalShots: 0,
          doneShots: 0,
          failedShots: 0,
          renderSecs: [],
          downloadSecs: [],
          totalSecs: [],
          cus: [],
        };
        benchmarkMap.set(key, entry);
      }
      entry.totalShots += 1;
      if (s.status === "done") {
        entry.doneShots += 1;
        if (typeof s.renderSec === "number") entry.renderSecs.push(s.renderSec);
        if (typeof s.downloadSec === "number")
          entry.downloadSecs.push(s.downloadSec);
        if (typeof s.totalSec === "number") entry.totalSecs.push(s.totalSec);
        if (typeof s.estimatedCu === "number") entry.cus.push(s.estimatedCu);
      } else if (s.status === "failed") {
        entry.failedShots += 1;
      }
    }

    const benchmarks: ColabBenchmarkRow[] = Array.from(benchmarkMap.values())
      .map((b) => {
        const attempts = b.doneShots + b.failedShots;
        return {
          gpu: b.gpu,
          mode: b.mode,
          totalShots: b.totalShots,
          doneShots: b.doneShots,
          failedShots: b.failedShots,
          successRate:
            attempts > 0 ? round((b.doneShots / attempts) * 100, 1) : null,
          avgRenderSec: average(b.renderSecs, 1),
          avgDownloadSec: average(b.downloadSecs, 1),
          avgTotalSec: average(b.totalSecs, 1),
          avgEstimatedCu: average(b.cus, 4),
        };
      })
      .sort((a, b) => b.totalShots - a.totalShots || a.gpu.localeCompare(b.gpu));

    const attributedCu = (r: (typeof filteredSessions)[number]) => {
      const runShare = runShares?.get(r.id);
      return runShare
        ? round(Math.max(0, r.cuUsed ?? 0) * runShare.share, 4)
        : null;
    };

    const { granularity, timeline } = buildTimeline(
      filteredShots,
      runShares
        ? filteredSessions.map((r) => ({
            createdAt: r.createdAt,
            cuUsed: attributedCu(r) ?? 0,
          }))
        : filteredSessions,
      range,
      now
    );

    const total =
      view === "shots" ? filteredShots.length : filteredSessions.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;

    const shotsPage: ColabShotRunItem[] =
      view === "shots"
        ? filteredShots.slice(offset, offset + pageSize).map((r) => ({
            id: r.id,
            runId: r.runId ?? null,
            taskId: r.taskId ?? null,
            generationId: r.generationId ?? null,
            projectId: r.projectId ?? null,
            projectName: r.projectName ?? null,
            episodeId: r.episodeId ?? null,
            episodeName: r.episodeName ?? null,
            shotId: r.shotId ?? null,
            shotName: r.shotName,
            colabUser: r.colabUser ?? null,
            gpu: r.gpu ?? null,
            gpuName: r.gpuName ?? null,
            mode: r.mode,
            width: r.width ?? null,
            height: r.height ?? null,
            length: r.length ?? null,
            steps: r.steps ?? null,
            refImageCount: r.refImageCount,
            seed: r.seed ?? null,
            status: ColabShotStatusSchema.catch("done").parse(r.status),
            failureStage: r.failureStage
              ? ColabFailureStageSchema.catch("unknown").parse(r.failureStage)
              : null,
            error: r.error ?? null,
            startedAt: r.startedAt ?? null,
            endedAt: r.endedAt,
            uploadWaitSec: r.uploadWaitSec ?? null,
            renderSec: r.renderSec ?? null,
            downloadSec: r.downloadSec ?? null,
            totalSec: r.totalSec ?? null,
            outputBytes: r.outputBytes ?? null,
            ratePerHour: r.ratePerHour ?? null,
            estimatedCu: r.estimatedCu ?? null,
          }))
        : [];

    const sessionsPage: ColabSessionRunItem[] =
      view === "sessions"
        ? filteredSessions.slice(offset, offset + pageSize).map((r) => {
            const agg = shotsByRun.get(r.id);
            return {
              id: r.id,
              sessionName: r.sessionName,
              colabUser: r.colabUser ?? null,
              gpu: r.gpu ?? null,
              gpuName: r.gpuName ?? null,
              vramGb: r.vramGb ?? null,
              status: r.status,
              stopReason: r.stopReason
                ? ColabStopReasonSchema.catch("user").parse(r.stopReason)
                : null,
              error: r.error ?? null,
              cuBefore: r.cuBefore ?? null,
              cuAfter: r.cuAfter ?? null,
              cuUsed: round(Math.max(0, r.cuUsed ?? 0), 4),
              attributedCu: attributedCu(r),
              budget: r.budget ?? null,
              ratePerHour: r.ratePerHour ?? null,
              allocateSec: r.allocateSec ?? null,
              setupSec: r.setupSec ?? null,
              setupComfyuiSec: r.setupComfyuiSec ?? null,
              downloadWeightsSec: r.downloadWeightsSec ?? null,
              startServerSec: r.startServerSec ?? null,
              renderSec: round(agg?.renderSec ?? 0, 1),
              idleSec: r.idleSec ?? null,
              wallSec: sessionWallSec(r.createdAt, r.endedAt),
              shotCount: agg?.count ?? 0,
              doneShots: agg?.done ?? 0,
              failedShots: agg?.failed ?? 0,
              createdAt: r.createdAt,
              endedAt: r.endedAt ?? null,
            };
          })
        : [];

    const payload: ColabUsageResponse = {
      range,
      view,
      granularity,
      filters: {
        gpu: gpuFilter,
        mode: modeFilter,
        status: statusFilter,
        account: accountFilter,
        project: projectFilter,
        episode: episodeFilter,
      },
      options: {
        gpus: Array.from(gpuSet).sort(),
        modes: Array.from(modeSet).sort(),
        accounts: Array.from(accountSet).sort(),
        projects: projectOptions.projects,
        hasUnassignedProject: projectOptions.hasUnassignedProject,
      },
      summary,
      benchmarks,
      timeline,
      shots: shotsPage,
      sessions: sessionsPage,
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
