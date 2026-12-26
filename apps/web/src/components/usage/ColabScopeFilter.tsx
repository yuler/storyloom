import type { ColabUsageOptions } from "@storyloom/shared";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const TRIGGER_CLASS = "h-7 max-w-44 bg-card px-2.5 text-xs";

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

  const projectLabel =
    project === "all"
      ? "全部项目"
      : project === "none"
        ? "未归属"
        : (selected?.name ?? "全部项目");

  const episodeValue = episodeDisabled ? "all" : episode;
  const episodeLabel =
    episodeValue === "all"
      ? "全部分集"
      : (selected?.episodes.find((ep) => ep.id === episodeValue)?.name ??
        "全部分集");

  return (
    <>
      <Select
        value={project}
        onValueChange={(value) => {
          if (value) onChange({ project: value, episode: "all" });
        }}
      >
        <SelectTrigger
          size="sm"
          aria-label="项目筛选"
          className={TRIGGER_CLASS}
        >
          <SelectValue>
            <span className="truncate">{projectLabel}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="w-auto min-w-36">
          <SelectItem value="all" className="text-xs">
            全部项目
          </SelectItem>
          {projects.map((p) => (
            <SelectItem key={p.id} value={p.id} className="text-xs">
              {p.name}
            </SelectItem>
          ))}
          {options?.hasUnassignedProject && (
            <SelectItem value="none" className="text-xs">
              未归属
            </SelectItem>
          )}
        </SelectContent>
      </Select>

      <Select
        value={episodeValue}
        disabled={episodeDisabled}
        onValueChange={(value) => {
          if (value) onChange({ project, episode: value });
        }}
      >
        <SelectTrigger
          size="sm"
          aria-label="分集筛选"
          className={TRIGGER_CLASS}
        >
          <SelectValue>
            <span className="truncate">{episodeLabel}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="w-auto min-w-36">
          <SelectItem value="all" className="text-xs">
            全部分集
          </SelectItem>
          {(selected?.episodes ?? []).map((ep) => (
            <SelectItem key={ep.id} value={ep.id} className="text-xs">
              {ep.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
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
