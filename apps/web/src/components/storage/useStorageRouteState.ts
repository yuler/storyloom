import { useCallback } from "react";
import type {
  StorageArchiveFilter,
  StorageCategoryFilter,
  StorageTimePreset,
  StorageVersionStatusFilter,
} from "@storyloom/shared";
import { useNavigate, useParams, useSearchParams } from "react-router";
import type { StorageRootTab } from "./storageChartData";

const VALID_TIME = new Set<StorageTimePreset>([
  "all",
  "7d",
  "30d",
  "older_30d",
  "older_90d",
]);
const VALID_ARCHIVE = new Set<StorageArchiveFilter>([
  "all",
  "active",
  "archived",
]);
const VALID_CATEGORY = new Set<StorageCategoryFilter>([
  "all",
  "project_episodes",
  "project_assets",
  "characters",
  "orphans",
]);
const VALID_VERSION = new Set<StorageVersionStatusFilter>([
  "all",
  "current",
  "historical",
  "discarded",
]);
const VALID_TAB = new Set<StorageRootTab>([
  "projects",
  "characters",
  "orphans",
]);

function parseParam<T extends string>(
  raw: string | null,
  valid: ReadonlySet<T>,
  fallback: T
): T {
  return raw && valid.has(raw as T) ? (raw as T) : fallback;
}

export function useStorageRouteState() {
  const navigate = useNavigate();
  const { projectId: routeProjectId, episodeId: routeEpisodeId } = useParams<{
    projectId?: string;
    episodeId?: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const time = parseParam(searchParams.get("time"), VALID_TIME, "all");
  const archive = parseParam(searchParams.get("archive"), VALID_ARCHIVE, "all");
  const category = parseParam(
    searchParams.get("category"),
    VALID_CATEGORY,
    "all"
  );
  const versionStatus = parseParam(
    searchParams.get("status"),
    VALID_VERSION,
    "all"
  );
  const rootTab = parseParam(searchParams.get("tab"), VALID_TAB, "projects");

  const selectedProjectId = routeProjectId ?? null;
  const selectedEpisodeId =
    routeProjectId && routeEpisodeId ? routeEpisodeId : null;

  const hasActiveFilters =
    time !== "all" ||
    archive !== "all" ||
    category !== "all" ||
    versionStatus !== "all";

  const buildQueryString = useCallback(
    (overrides?: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams);
      if (overrides) {
        for (const [k, v] of Object.entries(overrides)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
      }
      const qs = next.toString();
      return qs ? `?${qs}` : "";
    },
    [searchParams]
  );

  const updateFilterParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const goToRoot = useCallback(
    (tab?: StorageRootTab) => {
      const qs = buildQueryString(
        tab !== undefined ? { tab: tab === "projects" ? null : tab } : undefined
      );
      navigate(`/storage${qs}`);
    },
    [buildQueryString, navigate]
  );

  const goToProject = useCallback(
    (projectId: string) => {
      const qs = buildQueryString({ tab: null });
      navigate(`/storage/projects/${encodeURIComponent(projectId)}${qs}`);
    },
    [buildQueryString, navigate]
  );

  const goToEpisode = useCallback(
    (projectId: string, episodeId: string) => {
      const qs = buildQueryString({ tab: null });
      navigate(
        `/storage/projects/${encodeURIComponent(projectId)}/episodes/${encodeURIComponent(episodeId)}${qs}`
      );
    },
    [buildQueryString, navigate]
  );

  const setTime = useCallback(
    (v: StorageTimePreset) =>
      updateFilterParams({ time: v === "all" ? null : v }),
    [updateFilterParams]
  );

  const setArchive = useCallback(
    (v: StorageArchiveFilter) =>
      updateFilterParams({ archive: v === "all" ? null : v }),
    [updateFilterParams]
  );

  const setCategory = useCallback(
    (v: StorageCategoryFilter) => {
      if (v === "characters" || v === "orphans") {
        const qs = buildQueryString({ category: v, tab: v });
        navigate(`/storage${qs}`, {
          replace: !selectedProjectId && !selectedEpisodeId,
        });
        return;
      }
      updateFilterParams({ category: v === "all" ? null : v });
    },
    [buildQueryString, navigate, selectedEpisodeId, selectedProjectId, updateFilterParams]
  );

  const setVersionStatus = useCallback(
    (v: StorageVersionStatusFilter) =>
      updateFilterParams({ status: v === "all" ? null : v }),
    [updateFilterParams]
  );

  const setRootTab = useCallback(
    (tab: StorageRootTab) =>
      updateFilterParams({ tab: tab === "projects" ? null : tab }),
    [updateFilterParams]
  );

  const clearFilters = useCallback(() => {
    updateFilterParams({
      time: null,
      archive: null,
      category: null,
      status: null,
    });
  }, [updateFilterParams]);

  return {
    time,
    archive,
    category,
    versionStatus,
    rootTab,
    selectedProjectId,
    selectedEpisodeId,
    hasActiveFilters,
    setTime,
    setArchive,
    setCategory,
    setVersionStatus,
    setRootTab,
    clearFilters,
    goToRoot,
    goToProject,
    goToEpisode,
  };
}
