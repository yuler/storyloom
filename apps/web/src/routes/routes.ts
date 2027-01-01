export const ACTIVE_EPISODE_KEY = "storyloom:activeEpisodeId";
export const ACTIVE_PROJECT_KEY = "storyloom:activeProjectId";

export type EpisodeView = "canvas" | "storyboard" | "review";

export function episodePath(
  projectId: string,
  episodeId: string,
  view: EpisodeView = "canvas",
  nodeId?: string | null,
  sceneId?: string | null
): string {
  const base = `/projects/${projectId}/episodes/${episodeId}/${view}`;
  const params = new URLSearchParams();
  if (sceneId) params.set("scene", sceneId);
  if (view === "canvas" && nodeId) params.set("node", nodeId);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}
