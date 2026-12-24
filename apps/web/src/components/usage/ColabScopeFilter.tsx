import type { ColabUsageOptions } from "@storyloom/shared";

const SELECT_CLASS =
  "h-7 max-w-44 rounded-md border bg-card px-2 text-xs text-foreground disabled:opacity-50";

/** Linked project → episode selects for the Colab usage section. */
export function ColabScopeFilter({
  options,
  project,
  episode,
  onChange,
}: {
  options: ColabUsageOptions | undefined;
  project: string;
  episode: string;
  onChange: (next: { project: string; episode: string }) => void;
}) {
  const projects = options?.projects ?? [];
  const selected = projects.find((p) => p.id === project);
  const episodeDisabled = !selected;

  if (projects.length === 0 && !options?.hasUnassignedProject) return null;

  return (
    <>
      <select
        aria-label="项目筛选"
        value={project}
        onChange={(e) => onChange({ project: e.target.value, episode: "all" })}
        className={SELECT_CLASS}
      >
        <option value="all">全部项目</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        {options?.hasUnassignedProject && (
          <option value="none">未归属</option>
        )}
      </select>

      <select
        aria-label="分集筛选"
        value={episodeDisabled ? "all" : episode}
        disabled={episodeDisabled}
        onChange={(e) => onChange({ project, episode: e.target.value })}
        className={SELECT_CLASS}
      >
        <option value="all">全部分集</option>
        {(selected?.episodes ?? []).map((ep) => (
          <option key={ep.id} value={ep.id}>
            {ep.name}
          </option>
        ))}
      </select>
    </>
  );
}

/**
 * Returns the scope to fall back to when the current selection is no longer
 * present in the options (e.g. after the time range changed), or null if the
 * selection is still valid.
 */
export function resolveStaleScope(
  options: ColabUsageOptions,
  project: string,
  episode: string
): { project: string; episode: string } | null {
  if (project === "all") return null;
  if (project === "none") {
    return options.hasUnassignedProject ? null : { project: "all", episode: "all" };
  }
  const selected = options.projects.find((p) => p.id === project);
  if (!selected) return { project: "all", episode: "all" };
  if (episode !== "all" && !selected.episodes.some((ep) => ep.id === episode)) {
    return { project, episode: "all" };
  }
  return null;
}
