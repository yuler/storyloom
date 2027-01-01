import {
  isGenerationDiscarded,
  orderEpisodeShots as orderEpisodeShotsShared,
  type GenerationView,
  type Scene,
  type Shot,
} from "@storyloom/shared";
import type { EpisodeDetail } from "@/lib/api";

export function orderEpisodeShots(
  shots: Shot[],
  storyboard: EpisodeDetail["storyboard"],
  scenes?: Scene[]
): Shot[] {
  return orderEpisodeShotsShared(shots, {
    scenes,
    storyboardShots: storyboard?.shots,
  });
}

export function resolveActiveVideoByShotId(
  canvasOrCanvases:
    | EpisodeDetail["canvas"]
    | Array<EpisodeDetail["canvas"] | undefined>,
  generations: GenerationView[]
): Map<string, GenerationView> {
  const canvases = Array.isArray(canvasOrCanvases)
    ? canvasOrCanvases
    : [canvasOrCanvases];
  const activeVersionByShot = new Map<string, string>();
  for (const canvas of canvases) {
    if (!canvas) continue;
    const shotNodeToShotId = new Map<string, string>();
    const videoNodeActiveVersion = new Map<string, string>();
    for (const node of canvas.nodes ?? []) {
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
    for (const edge of canvas.edges ?? []) {
      const shotId = shotNodeToShotId.get(edge.source);
      const versionId = videoNodeActiveVersion.get(edge.target);
      if (shotId && versionId) {
        activeVersionByShot.set(shotId, versionId);
      }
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
