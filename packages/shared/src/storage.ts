import { z } from "zod";

export const StorageTimePresetSchema = z.enum([
  "all",
  "7d",
  "30d",
  "older_30d",
  "older_90d",
]);
export type StorageTimePreset = z.infer<typeof StorageTimePresetSchema>;

export const StorageArchiveFilterSchema = z.enum(["all", "active", "archived"]);
export type StorageArchiveFilter = z.infer<typeof StorageArchiveFilterSchema>;

export const StorageCategoryFilterSchema = z.enum([
  "all",
  "project_episodes",
  "project_assets",
  "characters",
  "orphans",
]);
export type StorageCategoryFilter = z.infer<typeof StorageCategoryFilterSchema>;

export const StorageVersionStatusFilterSchema = z.enum([
  "all",
  "current",
  "historical",
  "discarded",
]);
export type StorageVersionStatusFilter = z.infer<
  typeof StorageVersionStatusFilterSchema
>;

export const StorageCleanupActionSchema = z.enum([
  "discarded",
  "historical",
  "orphans",
]);
export type StorageCleanupAction = z.infer<typeof StorageCleanupActionSchema>;

export const StorageCleanupRequestSchema = z.object({
  actions: z.array(StorageCleanupActionSchema).min(1),
  projectId: z.string().min(1).optional(),
  episodeId: z.string().min(1).optional(),
  includeStorageOrphans: z.boolean().optional().default(true),
  dryRun: z.boolean().optional().default(false),
});
export type StorageCleanupRequest = z.infer<typeof StorageCleanupRequestSchema>;

export interface StorageVideoVersionItem {
  generationId: string;
  assetId: string;
  filename: string;
  size: number;
  status: "current" | "historical" | "discarded";
  generationStatus: string;
  createdAt: string;
}

export interface StorageShotItem {
  shotId: string;
  shotName: string;
  sortOrder: number;
  totalBytes: number;
  fileCount: number;
  currentVideoBytes: number;
  currentVideoCount: number;
  historicalVideoBytes: number;
  historicalVideoCount: number;
  discardedVideoBytes: number;
  discardedVideoCount: number;
  imageBytes: number;
  imageCount: number;
  reclaimableBytes: number;
  reclaimableCount: number;
  activeGenerationId: string | null;
  versions: StorageVideoVersionItem[];
}

export interface StorageEpisodeItem {
  episodeId: string;
  projectId: string;
  episodeName: string;
  archivedAt: string | null;
  updatedAt: string;
  totalBytes: number;
  fileCount: number;
  currentVideoBytes: number;
  currentVideoCount: number;
  historicalVideoBytes: number;
  historicalVideoCount: number;
  discardedVideoBytes: number;
  discardedVideoCount: number;
  stitchedExportBytes: number;
  stitchedExportCount: number;
  imageBytes: number;
  imageCount: number;
  reclaimableBytes: number;
  reclaimableCount: number;
  shotCount: number;
  shots: StorageShotItem[];
}

export interface StorageProjectItem {
  projectId: string;
  projectName: string;
  archivedAt: string | null;
  updatedAt: string;
  totalBytes: number;
  fileCount: number;
  currentVideoBytes: number;
  currentVideoCount: number;
  historicalVideoBytes: number;
  historicalVideoCount: number;
  discardedVideoBytes: number;
  discardedVideoCount: number;
  stitchedExportBytes: number;
  stitchedExportCount: number;
  imageBytes: number;
  imageCount: number;
  projectAssetBytes: number;
  projectAssetCount: number;
  reclaimableBytes: number;
  reclaimableCount: number;
  episodeCount: number;
  episodes: StorageEpisodeItem[];
}

export interface StorageCharacterItem {
  characterId: string;
  characterName: string;
  totalBytes: number;
  fileCount: number;
  usedByProjects: Array<{ projectId: string; projectName: string }>;
  unused: boolean;
  updatedAt: string;
}

export interface StorageOrphanAssetItem {
  kind: "db" | "storage";
  assetId: string | null;
  relPath: string;
  filename: string;
  mimeType: string | null;
  size: number;
  createdAt: string | null;
}

export interface StorageAuxStats {
  dbDriver: "local" | "turso";
  assetDriver: "local" | "s3";
  s3Bucket?: string;
  s3Prefix?: string;
  dbBytes: number | null;
  localCacheBytes: number | null;
  storageOrphanScanned: boolean;
}

export interface StorageSummary {
  totalBytes: number;
  fileCount: number;
  projectBytes: number;
  projectFileCount: number;
  projectAssetBytes: number;
  projectAssetFileCount: number;
  characterBytes: number;
  characterFileCount: number;
  orphanBytes: number;
  orphanFileCount: number;
  dbOrphanBytes: number;
  dbOrphanCount: number;
  storageOrphanBytes: number;
  storageOrphanCount: number;
  currentVideoBytes: number;
  currentVideoCount: number;
  historicalVideoBytes: number;
  historicalVideoCount: number;
  discardedVideoBytes: number;
  discardedVideoCount: number;
  imageAndExportBytes: number;
  imageAndExportCount: number;
  reclaimableBytes: number;
  reclaimableCount: number;
}

export interface StorageStatsResponse {
  generatedAt: string;
  filters: {
    time: StorageTimePreset;
    archive: StorageArchiveFilter;
    category: StorageCategoryFilter;
    versionStatus: StorageVersionStatusFilter;
    scanStorageOrphans: boolean;
  };
  aux: StorageAuxStats;
  summary: StorageSummary;
  projects: StorageProjectItem[];
  characters: StorageCharacterItem[];
  orphans: StorageOrphanAssetItem[];
}

export interface StorageCleanupBucket {
  count: number;
  bytes: number;
}

export interface StorageCleanupResult {
  dryRun: boolean;
  deletedGenerations: number;
  deletedAssets: number;
  deletedStorageFiles: number;
  freedBytes: number;
  breakdown: {
    discarded: StorageCleanupBucket;
    historical: StorageCleanupBucket;
    orphans: StorageCleanupBucket;
  };
}
