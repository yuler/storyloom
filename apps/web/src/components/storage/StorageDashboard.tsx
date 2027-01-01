import { useMemo, useState } from "react";
import type { StorageCleanupAction } from "@storyloom/shared";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, RefreshCw, Search } from "lucide-react";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useWorkspaceContext } from "@/layouts/WorkspaceLayout";
import { api, getApiErrorMessage } from "@/lib/api";
import { StorageDonutChart, StorageStackedBarChart } from "./StorageCharts";
import {
  buildDonutConfig,
  buildHealthDonutConfig,
  buildStackedBarConfig,
} from "./storageChartData";
import { formatBytes } from "./storageFormat";
import {
  StorageFilterBar,
  StorageKpiGrid,
  StorageScopeBar,
} from "./StorageOverviewBar";
import {
  CharactersStorageTable,
  EpisodesStorageTable,
  OrphansStorageTable,
  ProjectsStorageTable,
  ShotsStorageTable,
} from "./StorageTables";
import { useStorageRouteState } from "./useStorageRouteState";

const ACTION_LABELS: Record<StorageCleanupAction, string> = {
  discarded: "已废弃视频版本",
  historical: "历史非当前视频版本",
  orphans: "未引用孤立资源",
};

export function StorageDashboard() {
  const queryClient = useQueryClient();
  const { confirm, selectGlobalCharacter } = useWorkspaceContext();
  const {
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
  } = useStorageRouteState();

  const [scanStorageOrphans, setScanStorageOrphans] = useState<
    boolean | undefined
  >(undefined);
  const [cleaningAction, setCleaningAction] =
    useState<StorageCleanupAction | null>(null);

  const statsQuery = useQuery({
    queryKey: [
      "storage-stats",
      time,
      archive,
      category,
      versionStatus,
      scanStorageOrphans,
    ],
    queryFn: () =>
      api.storage.stats({
        time,
        archive,
        category,
        versionStatus,
        scanStorageOrphans,
      }),
    placeholderData: keepPreviousData,
  });

  const data = statsQuery.data;
  const summary = data?.summary;
  const aux = data?.aux;

  const selectedProject = useMemo(
    () =>
      selectedProjectId
        ? (data?.projects.find((p) => p.projectId === selectedProjectId) ??
          null)
        : null,
    [data?.projects, selectedProjectId]
  );

  const selectedEpisode = useMemo(
    () =>
      selectedProject && selectedEpisodeId
        ? (selectedProject.episodes.find(
            (e) => e.episodeId === selectedEpisodeId
          ) ?? null)
        : null,
    [selectedProject, selectedEpisodeId]
  );

  const missingDrilldownTarget =
    Boolean(data) &&
    !statsQuery.isLoading &&
    ((Boolean(selectedProjectId) && !selectedProject) ||
      (Boolean(selectedEpisodeId) && !selectedEpisode));

  const scopeLabel = selectedEpisode
    ? `${selectedProject?.projectName} / ${selectedEpisode.episodeName}`
    : selectedProject
      ? selectedProject.projectName
      : "全部存储";

  const scopeDiscardedBytes = selectedEpisode
    ? selectedEpisode.discardedVideoBytes
    : selectedProject
      ? selectedProject.discardedVideoBytes
      : (summary?.discardedVideoBytes ?? 0);

  const scopeHistoricalBytes = selectedEpisode
    ? selectedEpisode.historicalVideoBytes
    : selectedProject
      ? selectedProject.historicalVideoBytes
      : (summary?.historicalVideoBytes ?? 0);

  const scopeOrphanBytes =
    !selectedProject && !selectedEpisode ? (summary?.orphanBytes ?? 0) : 0;

  const handleCleanup = async (action: StorageCleanupAction) => {
    setCleaningAction(action);
    try {
      const payload = {
        actions: [action],
        ...(selectedProject && action !== "orphans"
          ? { projectId: selectedProject.projectId }
          : {}),
        ...(selectedEpisode && action !== "orphans"
          ? { episodeId: selectedEpisode.episodeId }
          : {}),
        includeStorageOrphans: aux?.storageOrphanScanned ?? true,
      };

      const preview = await api.storage.cleanup({ ...payload, dryRun: true });
      const totalItems =
        preview.deletedGenerations +
        preview.deletedAssets +
        preview.deletedStorageFiles;

      if (totalItems === 0 && preview.freedBytes === 0) {
        toast.add({
          title: "无需清理",
          description: `「${scopeLabel}」下没有可清理的${ACTION_LABELS[action]}`,
          type: "info",
        });
        return;
      }

      const detailLines = [
        `清理范围：${scopeLabel}`,
        `清理类型：${ACTION_LABELS[action]}`,
        preview.deletedGenerations > 0
          ? `视频版本记录：${preview.deletedGenerations} 个`
          : null,
        preview.deletedAssets > 0
          ? `媒体文件（数据库）：${preview.deletedAssets} 个`
          : null,
        preview.deletedStorageFiles > 0
          ? `存储残留文件：${preview.deletedStorageFiles} 个`
          : null,
        `预计释放空间：${formatBytes(preview.freedBytes)}`,
        action === "historical"
          ? "说明：将保留每个镜头当前采用/最新成功版本，不影响渲染中任务与拼接成片。"
          : null,
      ]
        .filter(Boolean)
        .join("\n");

      const ok = await confirm({
        title: `确认清理${ACTION_LABELS[action]}？`,
        description: detailLines,
        confirmLabel: `物理删除并释放 ${formatBytes(preview.freedBytes)}`,
        destructive: true,
      });
      if (!ok) return;

      const result = await api.storage.cleanup({ ...payload, dryRun: false });
      toast.add({
        title: "清理完成",
        description: `已释放 ${formatBytes(result.freedBytes)}（删除 ${result.deletedAssets + result.deletedStorageFiles} 个文件）`,
        type: "success",
      });
      await queryClient.invalidateQueries({ queryKey: ["storage-stats"] });
    } catch (err) {
      toast.add({
        title: "清理失败",
        description: getApiErrorMessage(err),
        type: "error",
      });
    } finally {
      setCleaningAction(null);
    }
  };

  const donutConfig = useMemo(
    () =>
      buildDonutConfig({
        selectedEpisode,
        selectedProject,
        summary,
        onSelectRootTab: setRootTab,
      }),
    [selectedEpisode, selectedProject, setRootTab, summary]
  );

  const healthDonutConfig = useMemo(
    () =>
      buildHealthDonutConfig({
        selectedEpisode,
        selectedProject,
        summary,
      }),
    [selectedEpisode, selectedProject, summary]
  );

  const barConfig = useMemo(
    () =>
      buildStackedBarConfig({
        selectedEpisode,
        selectedProject,
        rootTab,
        projects: data?.projects ?? [],
        characters: data?.characters ?? [],
        orphans: data?.orphans ?? [],
        onSelectProject: goToProject,
        onSelectEpisode: (epId) => {
          if (selectedProject) {
            goToEpisode(selectedProject.projectId, epId);
          }
        },
        onOpenCharacter: selectGlobalCharacter,
      }),
    [
      data?.characters,
      data?.orphans,
      data?.projects,
      goToEpisode,
      goToProject,
      rootTab,
      selectGlobalCharacter,
      selectedEpisode,
      selectedProject,
    ]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-muted/20">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-5 py-5">
        {/* Page Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <SidebarExpandButton />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight">
                  存储统计
                </h1>
                {aux && (
                  <Badge variant="outline" className="text-[10px]">
                    {aux.assetDriver === "s3"
                      ? `S3: ${aux.s3Bucket ?? "cloud"}`
                      : "本地存储"}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                按项目 / 分集 / 镜头版本分析空间占用，并支持一键安全清理冗余版本与孤立文件
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {aux?.assetDriver === "s3" && !aux.storageOrphanScanned && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setScanStorageOrphans(true)}
                disabled={statsQuery.isFetching}
                className="gap-1.5 text-xs"
              >
                <Search className="size-3.5" />
                扫描 S3 残留文件
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void statsQuery.refetch()}
              disabled={statsQuery.isFetching}
              className="gap-1.5 text-xs"
            >
              <RefreshCw
                className={`size-3.5 ${statsQuery.isFetching ? "animate-spin" : ""}`}
              />
              刷新
            </Button>
          </div>
        </header>

        <StorageFilterBar
          time={time}
          archive={archive}
          category={category}
          versionStatus={versionStatus}
          onTimeChange={setTime}
          onArchiveChange={setArchive}
          onCategoryChange={setCategory}
          onVersionStatusChange={setVersionStatus}
        />

        <StorageKpiGrid data={data} />

        <StorageScopeBar
          hasProjectRoute={Boolean(selectedProjectId)}
          projectName={selectedProject?.projectName ?? null}
          episodeName={selectedEpisode?.episodeName ?? null}
          cleaningAction={cleaningAction}
          scopeDiscardedBytes={scopeDiscardedBytes}
          scopeHistoricalBytes={scopeHistoricalBytes}
          scopeOrphanBytes={scopeOrphanBytes}
          showOrphanCleanup={!selectedProject && !selectedEpisode}
          onGoRoot={() => goToRoot()}
          onGoProject={() => {
            if (selectedProject) goToProject(selectedProject.projectId);
          }}
          onCleanup={(action) => void handleCleanup(action)}
        />

        {missingDrilldownTarget ? (
          <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card px-6 py-12 text-center">
            <AlertCircle className="size-7 text-muted-foreground" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold">
                当前筛选条件下未找到对应的
                {selectedProject ? "分集" : "项目"}
              </h2>
              <p className="text-xs text-muted-foreground">
                该{selectedProject ? "分集" : "项目"}
                可能已被当前筛选条件过滤，或者已经删除 / 尚无符合条件的存储记录。
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {hasActiveFilters && (
                <Button
                  variant="default"
                  size="sm"
                  onClick={clearFilters}
                  className="text-xs"
                >
                  清除筛选条件
                </Button>
              )}
              {selectedProject && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => goToProject(selectedProject.projectId)}
                  className="text-xs"
                >
                  返回「{selectedProject.projectName}」
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => goToRoot()}
                className="text-xs"
              >
                返回全部存储
              </Button>
            </div>
          </section>
        ) : (
          <>
            {/* Row 1: Dual Breakdown Donuts */}
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <StorageDonutChart
                title={donutConfig.title}
                subtitle={donutConfig.subtitle}
                slices={donutConfig.slices}
                totalBytes={donutConfig.totalBytes}
                headerBadge={donutConfig.headerBadge}
                centerValue={donutConfig.centerValue}
                centerLabel={donutConfig.centerLabel}
              />
              <StorageDonutChart
                title={healthDonutConfig.title}
                subtitle={healthDonutConfig.subtitle}
                slices={healthDonutConfig.slices}
                totalBytes={healthDonutConfig.totalBytes}
                headerBadge={healthDonutConfig.headerBadge}
                centerValue={healthDonutConfig.centerValue}
                centerLabel={healthDonutConfig.centerLabel}
              />
            </section>

            {/* Row 2: Ranking Chart + Detail Table Side-by-Side */}
            <section className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
              <div className="xl:col-span-5">
                <StorageStackedBarChart
                  title={barConfig.title}
                  subtitle={barConfig.subtitle}
                  items={barConfig.items}
                  showLegend={barConfig.showLegend}
                  emptyText={barConfig.emptyText}
                />
              </div>

              <div className="flex max-h-[min(65vh,620px)] flex-col overflow-hidden rounded-xl border bg-card xl:col-span-7">
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                  {selectedEpisode ? (
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">
                        镜头与视频版本明细（{selectedEpisode.shots.length}）
                      </h2>
                      <span className="text-[11px] text-muted-foreground">
                        点击镜头行可展开所有视频版本
                      </span>
                    </div>
                  ) : selectedProject ? (
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">
                        分集存储明细（{selectedProject.episodes.length}）
                      </h2>
                      {selectedProject.projectAssetBytes > 0 && (
                        <Badge variant="secondary" className="text-[10px]">
                          另含项目素材{" "}
                          {formatBytes(selectedProject.projectAssetBytes)} (
                          {selectedProject.projectAssetCount} 图)
                        </Badge>
                      )}
                    </div>
                  ) : (
                    <div className="inline-flex rounded-lg border bg-muted/30 p-0.5">
                      {(
                        [
                          {
                            id: "projects",
                            label: `项目 (${data?.projects.length ?? 0})`,
                          },
                          {
                            id: "characters",
                            label: `全局角色 (${data?.characters.length ?? 0})`,
                          },
                          {
                            id: "orphans",
                            label: `孤立资源 (${data?.orphans.length ?? 0})`,
                          },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setRootTab(tab.id)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            rootTab === tab.id
                              ? "bg-card text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedEpisode ? (
                  <ShotsStorageTable shots={selectedEpisode.shots} />
                ) : selectedProject ? (
                  <EpisodesStorageTable
                    episodes={selectedProject.episodes}
                    onSelectEpisode={(epId) =>
                      goToEpisode(selectedProject.projectId, epId)
                    }
                  />
                ) : rootTab === "projects" ? (
                  <ProjectsStorageTable
                    projects={data?.projects ?? []}
                    onSelectProject={goToProject}
                  />
                ) : rootTab === "characters" ? (
                  <CharactersStorageTable
                    characters={data?.characters ?? []}
                    onOpenCharacter={selectGlobalCharacter}
                  />
                ) : (
                  <OrphansStorageTable orphans={data?.orphans ?? []} />
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
