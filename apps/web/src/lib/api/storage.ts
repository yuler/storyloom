import type {
  StorageArchiveFilter,
  StorageCategoryFilter,
  StorageCleanupRequest,
  StorageCleanupResult,
  StorageStatsResponse,
  StorageTimePreset,
  StorageVersionStatusFilter,
} from "@storyloom/shared";
import { request } from "./core";

export interface StorageStatsParams {
  time?: StorageTimePreset;
  archive?: StorageArchiveFilter;
  category?: StorageCategoryFilter;
  versionStatus?: StorageVersionStatusFilter;
  scanStorageOrphans?: boolean;
}

export const storageApi = {
  stats: (params: StorageStatsParams = {}) => {
    const qs = new URLSearchParams();
    if (params.time) qs.set("time", params.time);
    if (params.archive) qs.set("archive", params.archive);
    if (params.category) qs.set("category", params.category);
    if (params.versionStatus) qs.set("versionStatus", params.versionStatus);
    if (params.scanStorageOrphans !== undefined) {
      qs.set("scanStorageOrphans", String(params.scanStorageOrphans));
    }
    const query = qs.toString();
    return request<StorageStatsResponse>(
      `/api/storage/stats${query ? `?${query}` : ""}`
    );
  },

  cleanup: (body: StorageCleanupRequest) =>
    request<StorageCleanupResult>("/api/storage/cleanup", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
