import type { ColabUsageProjectOption } from "@storyloom/shared";

/** "all" = no filter, "none" = rows without a project/episode, otherwise an id. */
export type ColabScopeFilter = string;

type ScopedShot = {
  runId: string | null;
  projectId: string | null;
  projectName: string | null;
  episodeId: string | null;
  episodeName: string | null;
  status: string;
  renderSec: number | null;
  totalSec: number | null;
  estimatedCu: number | null;
};

export function parseScopeFilter(raw: string | undefined): ColabScopeFilter {
  return (raw ?? "all").trim() || "all";
}

export function isScoped(project: ColabScopeFilter): boolean {
  return project !== "all";
}

/**
 * Project/episode match only. Mode and status filters are deliberately
 * ignored here so session CU apportionment is independent of them.
 */
export function matchesScope(
  row: Pick<ScopedShot, "projectId" | "episodeId">,
  project: ColabScopeFilter,
  episode: ColabScopeFilter
): boolean {
  if (project === "all") return true;
  if (project === "none") return !row.projectId;
  if (row.projectId !== project) return false;
  if (episode === "all") return true;
  if (episode === "none") return !row.episodeId;
  return row.episodeId === episode;
}

export function buildProjectOptions(rows: ScopedShot[]): {
  projects: ColabUsageProjectOption[];
  hasUnassignedProject: boolean;
} {
  const projectMap = new Map<
    string,
    { name: string; episodes: Map<string, string> }
  >();
  let hasUnassignedProject = false;
  // Rows arrive newest first, so the first name seen is the latest snapshot.
  for (const r of rows) {
    if (!r.projectId) {
      hasUnassignedProject = true;
      continue;
    }
    let entry = projectMap.get(r.projectId);
    if (!entry) {
      entry = { name: r.projectName || r.projectId, episodes: new Map() };
      projectMap.set(r.projectId, entry);
    }
    if (r.episodeId && !entry.episodes.has(r.episodeId)) {
      entry.episodes.set(r.episodeId, r.episodeName || r.episodeId);
    }
  }
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, "zh-CN");
  const projects = Array.from(projectMap.entries())
    .map(([id, p]) => ({
      id,
      name: p.name,
      episodes: Array.from(p.episodes.entries())
        .map(([eid, name]) => ({ id: eid, name }))
        .sort(byName),
    }))
    .sort(byName);
  return { projects, hasUnassignedProject };
}

export type RunShare = {
  /** Fraction (0..1] of the session attributed to the selected scope. */
  share: number;
  /** Active seconds of the matching shots in this session. */
  renderSec: number;
  /** Estimated CU of the matching shots in this session. */
  estimatedCu: number;
};

function activeSec(s: Pick<ScopedShot, "renderSec" | "totalSec">): number {
  const sec = s.renderSec ?? s.totalSec;
  return typeof sec === "number" && sec > 0 ? sec : 0;
}

/**
 * Per-session share of the selected project/episode. The share is the
 * matching shots' active seconds over all shots' active seconds in the
 * session; when no shot in the session has timings it falls back to shot
 * count. Sessions without matching shots are absent from the map.
 */
export function computeRunShares(
  rows: ScopedShot[],
  project: ColabScopeFilter,
  episode: ColabScopeFilter
): Map<string, RunShare> {
  const acc = new Map<
    string,
    {
      allSec: number;
      allCount: number;
      matchSec: number;
      matchCount: number;
      matchCu: number;
    }
  >();
  for (const s of rows) {
    if (!s.runId) continue;
    let a = acc.get(s.runId);
    if (!a) {
      a = { allSec: 0, allCount: 0, matchSec: 0, matchCount: 0, matchCu: 0 };
      acc.set(s.runId, a);
    }
    const sec = activeSec(s);
    a.allSec += sec;
    a.allCount += 1;
    if (matchesScope(s, project, episode)) {
      a.matchSec += sec;
      a.matchCount += 1;
      if (typeof s.estimatedCu === "number" && s.estimatedCu > 0) {
        a.matchCu += s.estimatedCu;
      }
    }
  }
  const out = new Map<string, RunShare>();
  for (const [runId, a] of acc) {
    if (a.matchCount === 0) continue;
    const share =
      a.allSec > 0 ? a.matchSec / a.allSec : a.matchCount / a.allCount;
    out.set(runId, {
      share,
      renderSec: a.matchSec,
      estimatedCu: a.matchCu,
    });
  }
  return out;
}
