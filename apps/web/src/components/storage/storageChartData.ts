import type {
  StorageEpisodeItem,
  StorageProjectItem,
  StorageStatsResponse,
} from "@storyloom/shared";
import type { DonutSlice, StackedBarItem } from "./StorageCharts";

export function buildDonutConfig(params: {
  selectedEpisode: StorageEpisodeItem | null;
  selectedProject: StorageProjectItem | null;
  summary: StorageStatsResponse["summary"] | undefined;
  onSelectRootTab: (tab: "projects" | "characters" | "orphans") => void;
}): {
  title: string;
  subtitle: string;
  totalBytes: number;
  slices: DonutSlice[];
} {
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

export function buildStackedBarConfig(params: {
  selectedEpisode: StorageEpisodeItem | null;
  selectedProject: StorageProjectItem | null;
  projects: StorageProjectItem[];
  onSelectProject: (projectId: string) => void;
  onSelectEpisode: (episodeId: string) => void;
}): {
  title: string;
  subtitle: string;
  items: StackedBarItem[];
} {
  const {
    selectedEpisode,
    selectedProject,
    projects,
    onSelectProject,
    onSelectEpisode,
  } = params;

  if (selectedEpisode) {
    const sortedShots = [...selectedEpisode.shots].sort(
      (a, b) => b.totalBytes - a.totalBytes
    );
    return {
      title: "镜头存储排行（Top 12）",
      subtitle: "按单个镜头占用降序排列，颜色区分视频版本状态",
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

  return {
    title: "项目存储排行",
    subtitle: "点击项目条形可下钻到分集与镜头明细",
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
