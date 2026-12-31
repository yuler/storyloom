import type {
  StorageCharacterItem,
  StorageEpisodeItem,
  StorageOrphanAssetItem,
  StorageProjectItem,
  StorageStatsResponse,
} from "@storyloom/shared";
import type { DonutSlice, StackedBarItem } from "./StorageCharts";
import { formatPercent } from "./storageFormat";

export type StorageRootTab = "projects" | "characters" | "orphans";

export interface DonutConfig {
  title: string;
  subtitle: string;
  totalBytes: number;
  headerBadge?: string;
  centerValue?: string;
  centerLabel?: string;
  slices: DonutSlice[];
}

export function buildDonutConfig(params: {
  selectedEpisode: StorageEpisodeItem | null;
  selectedProject: StorageProjectItem | null;
  summary: StorageStatsResponse["summary"] | undefined;
  onSelectRootTab: (tab: StorageRootTab) => void;
}): DonutConfig {
  const { selectedEpisode, selectedProject, summary, onSelectRootTab } = params;

  if (selectedEpisode) {
    return {
      title: "分集占用构成",
      subtitle: `${selectedEpisode.episodeName} 各类资源占比`,
      totalBytes: selectedEpisode.totalBytes,
      slices: [
        {
          id: "current",
          label: "当前视频",
          bytes: selectedEpisode.currentVideoBytes,
          count: selectedEpisode.currentVideoCount,
          color: "#10b981",
        },
        {
          id: "historical",
          label: "历史版本",
          bytes: selectedEpisode.historicalVideoBytes,
          count: selectedEpisode.historicalVideoCount,
          color: "#f59e0b",
        },
        {
          id: "discarded",
          label: "已废弃",
          bytes: selectedEpisode.discardedVideoBytes,
          count: selectedEpisode.discardedVideoCount,
          color: "#f43f5e",
        },
        {
          id: "export",
          label: "拼接成片",
          bytes: selectedEpisode.stitchedExportBytes,
          count: selectedEpisode.stitchedExportCount,
          color: "#0ea5e9",
        },
        {
          id: "images",
          label: "关键帧与画布图",
          bytes: selectedEpisode.imageBytes,
          count: selectedEpisode.imageCount,
          color: "#8b5cf6",
        },
      ],
    };
  }

  if (selectedProject) {
    const epBytes =
      selectedProject.totalBytes - selectedProject.projectAssetBytes;
    return {
      title: "项目占用构成",
      subtitle: `${selectedProject.projectName} 分集与素材占比`,
      totalBytes: selectedProject.totalBytes,
      slices: [
        {
          id: "current",
          label: "当前视频",
          bytes: selectedProject.currentVideoBytes,
          count: selectedProject.currentVideoCount,
          color: "#10b981",
        },
        {
          id: "historical",
          label: "历史版本",
          bytes: selectedProject.historicalVideoBytes,
          count: selectedProject.historicalVideoCount,
          color: "#f59e0b",
        },
        {
          id: "discarded",
          label: "已废弃",
          bytes: selectedProject.discardedVideoBytes,
          count: selectedProject.discardedVideoCount,
          color: "#f43f5e",
        },
        {
          id: "ep_other",
          label: "成片与画布图",
          bytes: Math.max(
            0,
            epBytes -
              selectedProject.currentVideoBytes -
              selectedProject.historicalVideoBytes -
              selectedProject.discardedVideoBytes
          ),
          count:
            selectedProject.stitchedExportCount + selectedProject.imageCount,
          color: "#0ea5e9",
        },
        {
          id: "proj_assets",
          label: "项目素材（场景/道具）",
          bytes: selectedProject.projectAssetBytes,
          count: selectedProject.projectAssetCount,
          color: "#8b5cf6",
        },
      ],
    };
  }

  return {
    title: "全局大类占比",
    subtitle: "点击图例可切换下方明细页签",
    totalBytes: summary?.totalBytes ?? 0,
    slices: [
      {
        id: "projects",
        label: "项目与分集",
        bytes: summary?.projectBytes ?? 0,
        count: summary?.projectFileCount ?? 0,
        color: "#10b981",
        onClick: () => onSelectRootTab("projects"),
      },
      {
        id: "characters",
        label: "全局角色库",
        bytes: summary?.characterBytes ?? 0,
        count: summary?.characterFileCount ?? 0,
        color: "#8b5cf6",
        onClick: () => onSelectRootTab("characters"),
      },
      {
        id: "orphans",
        label: "未引用孤立资源",
        bytes: summary?.orphanBytes ?? 0,
        count: summary?.orphanFileCount ?? 0,
        color: "#f43f5e",
        onClick: () => onSelectRootTab("orphans"),
      },
    ],
  };
}

export function buildHealthDonutConfig(params: {
  selectedEpisode: StorageEpisodeItem | null;
  selectedProject: StorageProjectItem | null;
  summary: StorageStatsResponse["summary"] | undefined;
}): DonutConfig {
  const { selectedEpisode, selectedProject, summary } = params;

  const scope = selectedEpisode ?? selectedProject ?? null;
  const totalBytes = scope ? scope.totalBytes : (summary?.totalBytes ?? 0);
  const currentVideoBytes = scope
    ? scope.currentVideoBytes
    : (summary?.currentVideoBytes ?? 0);
  const historicalVideoBytes = scope
    ? scope.historicalVideoBytes
    : (summary?.historicalVideoBytes ?? 0);
  const discardedVideoBytes = scope
    ? scope.discardedVideoBytes
    : (summary?.discardedVideoBytes ?? 0);
  const orphanBytes = scope ? 0 : (summary?.orphanBytes ?? 0);
  const reclaimableBytes =
    historicalVideoBytes + discardedVideoBytes + orphanBytes;
  const effectiveOtherBytes = Math.max(
    0,
    totalBytes - currentVideoBytes - reclaimableBytes
  );

  const reclaimablePct = formatPercent(reclaimableBytes, totalBytes);
  const slices: DonutSlice[] = [
    {
      id: "effective_video",
      label: "有效视频（当前采用）",
      bytes: currentVideoBytes,
      count: scope
        ? scope.currentVideoCount
        : (summary?.currentVideoCount ?? 0),
      color: "#10b981",
    },
    {
      id: "effective_assets",
      label: scope ? "有效图片与素材" : "有效图片、成片与角色",
      bytes: effectiveOtherBytes,
      count: 0,
      color: "#0ea5e9",
    },
    {
      id: "historical",
      label: "历史版本（可精简）",
      bytes: historicalVideoBytes,
      count: scope
        ? scope.historicalVideoCount
        : (summary?.historicalVideoCount ?? 0),
      color: "#f59e0b",
    },
    {
      id: "discarded",
      label: "已废弃版本（可清理）",
      bytes: discardedVideoBytes,
      count: scope
        ? scope.discardedVideoCount
        : (summary?.discardedVideoCount ?? 0),
      color: "#f43f5e",
    },
  ];

  if (!scope) {
    slices.push({
      id: "orphans",
      label: "孤立资源（可清理）",
      bytes: orphanBytes,
      count: summary?.orphanFileCount ?? 0,
      color: "#a855f7",
    });
  }

  return {
    title: "空间健康度与可释放占比",
    subtitle:
      reclaimableBytes > 0
        ? "有效保留资产与历史/废弃/孤立冗余空间对比"
        : "当前范围内无冗余版本或孤立文件",
    totalBytes,
    headerBadge:
      totalBytes > 0
        ? reclaimableBytes > 0
          ? `可释放 ${reclaimablePct}`
          : "已很干净"
        : undefined,
    centerValue: totalBytes > 0 ? reclaimablePct : "0%",
    centerLabel: "可释放占比",
    slices,
  };
}

export function buildStackedBarConfig(params: {
  selectedEpisode: StorageEpisodeItem | null;
  selectedProject: StorageProjectItem | null;
  rootTab: StorageRootTab;
  projects: StorageProjectItem[];
  characters: StorageCharacterItem[];
  orphans: StorageOrphanAssetItem[];
  onSelectProject: (projectId: string) => void;
  onSelectEpisode: (episodeId: string) => void;
  onOpenCharacter: (characterId: string) => void;
}): {
  title: string;
  subtitle: string;
  showLegend: boolean;
  emptyText?: string;
  items: StackedBarItem[];
} {
  const {
    selectedEpisode,
    selectedProject,
    rootTab,
    projects,
    characters,
    orphans,
    onSelectProject,
    onSelectEpisode,
    onOpenCharacter,
  } = params;

  if (selectedEpisode) {
    const sortedShots = [...selectedEpisode.shots].sort(
      (a, b) => b.totalBytes - a.totalBytes
    );
    return {
      title: "镜头存储排行（Top 12）",
      subtitle: "按单个镜头占用降序排列，颜色区分视频版本状态",
      showLegend: true,
      items: sortedShots.map((s) => ({
        id: s.shotId,
        label: s.shotName,
        sublabel: `${s.versions.length} 个视频版本`,
        totalBytes: s.totalBytes,
        reclaimableBytes: s.reclaimableBytes,
        currentVideoBytes: s.currentVideoBytes,
        historicalVideoBytes: s.historicalVideoBytes,
        discardedVideoBytes: s.discardedVideoBytes,
        imageAndExportBytes: s.imageBytes,
      })),
    };
  }

  if (selectedProject) {
    return {
      title: "分集存储排行",
      subtitle: "点击分集条形可下钻查看镜头与多版本明细",
      showLegend: true,
      items: selectedProject.episodes.map((ep) => ({
        id: ep.episodeId,
        label: ep.episodeName,
        sublabel: ep.archivedAt ? "已归档" : `${ep.shotCount} 镜头`,
        totalBytes: ep.totalBytes,
        reclaimableBytes: ep.reclaimableBytes,
        currentVideoBytes: ep.currentVideoBytes,
        historicalVideoBytes: ep.historicalVideoBytes,
        discardedVideoBytes: ep.discardedVideoBytes,
        imageAndExportBytes: ep.imageBytes + ep.stitchedExportBytes,
        onClick: () => onSelectEpisode(ep.episodeId),
      })),
    };
  }

  if (rootTab === "characters") {
    const sortedChars = [...characters].sort(
      (a, b) => b.totalBytes - a.totalBytes
    );
    return {
      title: "全局角色存储排行（Top 12）",
      subtitle: "点击角色条形可直接打开角色详情页",
      showLegend: false,
      emptyText: "暂无全局角色存储记录",
      items: sortedChars.map((ch) => ({
        id: ch.characterId,
        label: ch.characterName,
        sublabel: ch.unused
          ? `未使用 · ${ch.fileCount} 图`
          : `${ch.usedByProjects.length} 项目引用 · ${ch.fileCount} 图`,
        totalBytes: ch.totalBytes,
        reclaimableBytes: 0,
        currentVideoBytes: 0,
        historicalVideoBytes: 0,
        discardedVideoBytes: 0,
        imageAndExportBytes: ch.totalBytes,
        onClick: () => onOpenCharacter(ch.characterId),
      })),
    };
  }

  if (rootTab === "orphans") {
    const sortedOrphans = [...orphans].sort((a, b) => b.size - a.size);
    return {
      title: "孤立资源大小排行（Top 12）",
      subtitle: "按单个未引用文件体积降序排列，可一键清理释放",
      showLegend: false,
      emptyText: "未发现孤立资源，存储很干净",
      items: sortedOrphans.map((o) => ({
        id: `${o.kind}:${o.relPath}`,
        label: o.filename,
        sublabel: o.kind === "db" ? "库内无引用" : "存储残留",
        totalBytes: o.size,
        reclaimableBytes: o.size,
        currentVideoBytes: 0,
        historicalVideoBytes: 0,
        discardedVideoBytes: o.size,
        imageAndExportBytes: 0,
      })),
    };
  }

  return {
    title: "项目存储排行",
    subtitle: "点击项目条形可下钻到分集与镜头明细",
    showLegend: true,
    items: projects.map((p) => ({
      id: p.projectId,
      label: p.projectName,
      sublabel: p.archivedAt ? "已归档" : `${p.episodeCount} 集`,
      totalBytes: p.totalBytes,
      reclaimableBytes: p.reclaimableBytes,
      currentVideoBytes: p.currentVideoBytes,
      historicalVideoBytes: p.historicalVideoBytes,
      discardedVideoBytes: p.discardedVideoBytes,
      imageAndExportBytes:
        p.imageBytes + p.stitchedExportBytes + p.projectAssetBytes,
      onClick: () => onSelectProject(p.projectId),
    })),
  };
}
