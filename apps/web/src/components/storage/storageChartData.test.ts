import { describe, expect, it } from "bun:test";
import type {
  StorageCharacterItem,
  StorageOrphanAssetItem,
  StorageProjectItem,
  StorageStatsResponse,
} from "@storyloom/shared";
import {
  buildHealthDonutConfig,
  buildStackedBarConfig,
} from "./storageChartData";

const summaryFixture: StorageStatsResponse["summary"] = {
  totalBytes: 1000,
  fileCount: 10,
  projectBytes: 700,
  projectFileCount: 7,
  projectAssetBytes: 100,
  projectAssetFileCount: 2,
  characterBytes: 200,
  characterFileCount: 2,
  orphanBytes: 100,
  orphanFileCount: 1,
  dbOrphanBytes: 100,
  dbOrphanCount: 1,
  storageOrphanBytes: 0,
  storageOrphanCount: 0,
  currentVideoBytes: 300,
  currentVideoCount: 2,
  historicalVideoBytes: 150,
  historicalVideoCount: 2,
  discardedVideoBytes: 50,
  discardedVideoCount: 1,
  imageAndExportBytes: 400,
  imageAndExportCount: 4,
  reclaimableBytes: 300,
  reclaimableCount: 4,
};

const projectFixture: StorageProjectItem = {
  projectId: "proj-1",
  projectName: "测试项目",
  archivedAt: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  totalBytes: 700,
  fileCount: 7,
  episodeCount: 1,
  currentVideoBytes: 300,
  currentVideoCount: 2,
  historicalVideoBytes: 150,
  historicalVideoCount: 2,
  discardedVideoBytes: 50,
  discardedVideoCount: 1,
  stitchedExportBytes: 0,
  stitchedExportCount: 0,
  imageBytes: 100,
  imageCount: 2,
  projectAssetBytes: 100,
  projectAssetCount: 2,
  reclaimableBytes: 200,
  reclaimableCount: 3,
  episodes: [],
};

const characterFixture: StorageCharacterItem = {
  characterId: "char-1",
  characterName: "林七夜",
  totalBytes: 200,
  fileCount: 4,
  usedByProjects: [{ projectId: "proj-1", projectName: "测试项目" }],
  unused: false,
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const orphanFixture: StorageOrphanAssetItem = {
  kind: "db",
  assetId: "asset-1",
  filename: "orphan.mp4",
  relPath: "orphan.mp4",
  size: 100,
  mimeType: "video/mp4",
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("storageChartData", () => {
  it("computes root health donut slices and reclaimable percentage", () => {
    const cfg = buildHealthDonutConfig({
      selectedEpisode: null,
      selectedProject: null,
      summary: summaryFixture,
    });

    expect(cfg.totalBytes).toBe(1000);
    expect(cfg.centerValue).toBe("30%");
    expect(cfg.headerBadge).toBe("可释放 30%");
    const byId = Object.fromEntries(cfg.slices.map((s) => [s.id, s.bytes]));
    expect(byId.effective_video).toBe(300);
    expect(byId.effective_assets).toBe(400);
    expect(byId.historical).toBe(150);
    expect(byId.discarded).toBe(50);
    expect(byId.orphans).toBe(100);
  });

  it("switches stacked bar chart with rootTab (projects / characters / orphans)", () => {
    const common = {
      selectedEpisode: null,
      selectedProject: null,
      projects: [projectFixture],
      characters: [characterFixture],
      orphans: [orphanFixture],
      onSelectProject: () => {},
      onSelectEpisode: () => {},
      onOpenCharacter: () => {},
    };

    const projCfg = buildStackedBarConfig({ ...common, rootTab: "projects" });
    expect(projCfg.showLegend).toBe(true);
    expect(projCfg.items[0]?.id).toBe("proj-1");

    const charCfg = buildStackedBarConfig({ ...common, rootTab: "characters" });
    expect(charCfg.showLegend).toBe(false);
    expect(charCfg.items[0]?.id).toBe("char-1");

    const orphanCfg = buildStackedBarConfig({ ...common, rootTab: "orphans" });
    expect(orphanCfg.showLegend).toBe(false);
    expect(orphanCfg.items[0]?.label).toBe("orphan.mp4");
  });
});
