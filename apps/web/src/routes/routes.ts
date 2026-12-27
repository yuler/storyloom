export const ACTIVE_EPISODE_KEY = "storyloom:activeEpisodeId";
export const ACTIVE_PROJECT_KEY = "storyloom:activeProjectId";

export type EpisodeView = "canvas" | "storyboard" | "review";

export function episodePath(
  projectId: string,
  episodeId: string,
  view: EpisodeView = "canvas",
  nodeId?: string | null
): string {
  const base = `/projects/${projectId}/episodes/${episodeId}/${view}`;
  if (view === "canvas" && nodeId) {
    return `${base}?node=${encodeURIComponent(nodeId)}`;
  }
  return base;
}
