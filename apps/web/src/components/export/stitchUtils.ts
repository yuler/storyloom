import {
  isGenerationDiscarded,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";
import type { EpisodeDetail } from "@/lib/api";

export function orderEpisodeShots(
  shots: Shot[],
  storyboard: EpisodeDetail["storyboard"]
): Shot[] {
  const sorted = [...shots].sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.createdAt.localeCompare(b.createdAt)
  );
  const sbShots = storyboard?.shots;
  if (!sbShots || sbShots.length === 0) return sorted;

  const byId = new Map(sorted.map((s) => [s.id, s]));
  const ordered: Shot[] = [];
  const seen = new Set<string>();
  for (const sb of [...sbShots].sort((a, b) => a.order - b.order)) {
    if (sb.syncedShotId) {
      const row = byId.get(sb.syncedShotId);
      if (row && !seen.has(row.id)) {
        ordered.push(row);
        seen.add(row.id);
      }
    }
  }
  for (const row of sorted) {
    if (!seen.has(row.id)) {
      ordered.push(row);
      seen.add(row.id);
    }
  }
  return ordered;
}

export function resolveActiveVideoByShotId(
  canvas: EpisodeDetail["canvas"],
  generations: GenerationView[]
): Map<string, GenerationView> {
  const shotNodeToShotId = new Map<string, string>();
  const videoNodeActiveVersion = new Map<string, string>();
  for (const node of canvas?.nodes ?? []) {
    if (node.type === "shot" && typeof node.data?.shotId === "string") {
      shotNodeToShotId.set(node.id, node.data.shotId);
    } else if (
      node.type === "video" &&
      typeof node.data?.activeVersionId === "string" &&
      node.data.activeVersionId.trim()
    ) {
      videoNodeActiveVersion.set(node.id, node.data.activeVersionId);
    }
  }
  const activeVersionByShot = new Map<string, string>();
  for (const edge of canvas?.edges ?? []) {
    const shotId = shotNodeToShotId.get(edge.source);
    const versionId = videoNodeActiveVersion.get(edge.target);
    if (shotId && versionId) {
      activeVersionByShot.set(shotId, versionId);
    }
  }

  const doneByShot = new Map<string, GenerationView[]>();
  for (const g of generations) {
    if (g.status === "done" && g.assetUrl && !isGenerationDiscarded(g)) {
      const list = doneByShot.get(g.shotId) ?? [];
      list.push(g);
      doneByShot.set(g.shotId, list);
    }
  }

  const chosenMap = new Map<string, GenerationView>();
  for (const [shotId, list] of doneByShot.entries()) {
    const sortedList = [...list].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt)
    );
    const activeId = activeVersionByShot.get(shotId);
    const chosen =
      (activeId ? sortedList.find((g) => g.id === activeId) : undefined) ??
      sortedList[sortedList.length - 1];
    if (chosen) chosenMap.set(shotId, chosen);
  }
  return chosenMap;
}

export function summarizeReviewWarnings(shots: Shot[]): string {
  let needsRerun = 0;
  let pending = 0;
  let unreviewed = 0;
  for (const s of shots) {
    const st = s.reviewStatus ?? "unreviewed";
    if (st === "needs_rerun") needsRerun += 1;
    else if (st === "pending") pending += 1;
    else if (st === "unreviewed") unreviewed += 1;
  }
  const parts: string[] = [];
  if (needsRerun > 0) parts.push(`${needsRerun} 镜待重跑`);
  if (pending > 0) parts.push(`${pending} 镜待定`);
  if (unreviewed > 0) parts.push(`${unreviewed} 镜未审`);
  return parts.join("、");
}
