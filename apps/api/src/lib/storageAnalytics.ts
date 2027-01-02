import type {
  ProjectCastMember,
  StorageArchiveFilter,
  StorageAuxStats,
  StorageCategoryFilter,
  StorageCharacterItem,
  StorageEpisodeItem,
  StorageProjectItem,
  StorageShotItem,
  StorageStatsResponse,
  StorageSummary,
  StorageTimePreset,
  StorageVersionStatusFilter,
} from "@storyloom/shared";
import { getAssetStorageConfig, getDatabaseConfig } from "../config";
import type { AppDb } from "../db";
import {
  assets,
  characterImages,
  characters,
  episodes,
  generations,
  projectAssetImages,
  projectAssets,
  projects,
  scenes,
  shots,
} from "../db/schema";
import { parseJson } from "./ids";
import {
  collectOrphanAssets,
  getDirTotalBytes,
  getLocalDbBytes,
  matchesArchiveFilter,
  matchesTimePreset,
} from "./storageHelpers";
import {
  collectEpisodeAssetRefs,
  resolveActiveGenerationId,
} from "./storageRefs";

export interface StorageStatsOptions {
  time?: StorageTimePreset;
  archive?: StorageArchiveFilter;
  category?: StorageCategoryFilter;
  versionStatus?: StorageVersionStatusFilter;
  scanStorageOrphans?: boolean;
  now?: Date;
}

export async function computeStorageStats(
  db: AppDb,
  opts: StorageStatsOptions = {}
): Promise<StorageStatsResponse> {
  const assetCfg = getAssetStorageConfig();
  const dbCfg = getDatabaseConfig();
  const time: StorageTimePreset = opts.time ?? "all";
  const archive: StorageArchiveFilter = opts.archive ?? "all";
  const category: StorageCategoryFilter = opts.category ?? "all";
  const versionStatus: StorageVersionStatusFilter = opts.versionStatus ?? "all";
  const scanStorageOrphans =
    opts.scanStorageOrphans ?? assetCfg.driver === "local";
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();

  const [
    assetRows,
    projectRows,
    episodeRows,
    sceneRows,
    shotRows,
    genRows,
    projectAssetRows,
    projectAssetImageRows,
    characterRows,
    characterImageRows,
  ] = await Promise.all([
    db.select().from(assets),
    db.select().from(projects),
    db.select().from(episodes),
    db.select().from(scenes),
    db.select().from(shots),
    db.select().from(generations),
    db.select().from(projectAssets),
    db.select().from(projectAssetImages),
    db.select().from(characters),
    db.select().from(characterImages),
  ]);

  const scenesByEpisode = new Map<string, typeof sceneRows>();
  for (const sc of sceneRows) {
    const list = scenesByEpisode.get(sc.episodeId) ?? [];
    list.push(sc);
    scenesByEpisode.set(sc.episodeId, list);
  }

  const assetById = new Map(assetRows.map((a) => [a.id, a]));
  const projectById = new Map(projectRows.map((p) => [p.id, p]));
  const episodesByProject = new Map<string, typeof episodeRows>();
  for (const ep of episodeRows) {
    const list = episodesByProject.get(ep.projectId) ?? [];
    list.push(ep);
    episodesByProject.set(ep.projectId, list);
  }
  const shotsByEpisode = new Map<string, typeof shotRows>();
  for (const s of shotRows) {
    const list = shotsByEpisode.get(s.episodeId) ?? [];
    list.push(s);
    shotsByEpisode.set(s.episodeId, list);
  }
  const gensByShot = new Map<string, typeof genRows>();
  for (const g of genRows) {
    const list = gensByShot.get(g.shotId) ?? [];
    list.push(g);
    gensByShot.set(g.shotId, list);
  }

  // Track globally attributed DB assets so no asset is double-counted across categories
  const attributedAssetIds = new Set<string>();
  const allReferencedAssetIds = new Set<string>();

  // Pre-collect episode + scene canvas/storyboard/export/bgm refs
  const episodeRefsById = new Map(
    episodeRows.map((ep) => {
      const refs = collectEpisodeAssetRefs(ep, scenesByEpisode.get(ep.id));
      for (const id of refs.allReferencedAssetIds) {
        allReferencedAssetIds.add(id);
      }
      return [ep.id, refs];
    })
  );
  for (const g of genRows) {
    if (g.assetId) allReferencedAssetIds.add(g.assetId);
  }
  for (const img of projectAssetImageRows) {
    allReferencedAssetIds.add(img.assetId);
  }
  for (const img of characterImageRows) {
    allReferencedAssetIds.add(img.assetId);
  }

  // Map project asset images to projectId
  const projectAssetToProject = new Map(
    projectAssetRows.map((pa) => [pa.id, pa.projectId])
  );
  const projectAssetIdsByProject = new Map<string, Set<string>>();
  for (const img of projectAssetImageRows) {
    const projectId = projectAssetToProject.get(img.projectAssetId);
    if (!projectId) continue;
    let set = projectAssetIdsByProject.get(projectId);
    if (!set) {
      set = new Set<string>();
      projectAssetIdsByProject.set(projectId, set);
    }
    set.add(img.assetId);
  }

  // Map character usage across projects via projects.castJson
  const charUsedByProjects = new Map<
    string,
    Array<{ projectId: string; projectName: string }>
  >();
  for (const proj of projectRows) {
    const cast = parseJson<ProjectCastMember[]>(proj.castJson, []);
    const seen = new Set<string>();
    for (const member of cast) {
      if (!member.characterId || seen.has(member.characterId)) continue;
      seen.add(member.characterId);
      const list = charUsedByProjects.get(member.characterId) ?? [];
      list.push({ projectId: proj.id, projectName: proj.name });
      charUsedByProjects.set(member.characterId, list);
    }
  }

  const includeProjectEpisodes =
    category === "all" || category === "project_episodes";
  const includeProjectAssets =
    category === "all" || category === "project_assets";
  const includeCharacters =
    (category === "all" || category === "characters") &&
    versionStatus === "all";
  const includeOrphans =
    (category === "all" || category === "orphans") && versionStatus === "all";

  const projectItems: StorageProjectItem[] = [];

  for (const proj of projectRows) {
    if (!matchesArchiveFilter(proj.archivedAt, archive)) continue;

    const projEps = episodesByProject.get(proj.id) ?? [];
    const episodeItems: StorageEpisodeItem[] = [];

    if (includeProjectEpisodes) {
      for (const ep of projEps) {
        if (!matchesArchiveFilter(ep.archivedAt, archive)) continue;

        const refs = episodeRefsById.get(ep.id)!;
        const epShots = (shotsByEpisode.get(ep.id) ?? []).sort(
          (a, b) => a.sortOrder - b.sortOrder
        );
        const shotItems: StorageShotItem[] = [];

        let epTotalBytes = 0;
        let epFileCount = 0;
        let epCurrentBytes = 0;
        let epCurrentCount = 0;
        let epHistBytes = 0;
        let epHistCount = 0;
        let epDiscBytes = 0;
        let epDiscCount = 0;
        let epExportBytes = 0;
        let epExportCount = 0;
        let epImageBytes = 0;
        let epImageCount = 0;

        for (const shot of epShots) {
          const shotGens = gensByShot.get(shot.id) ?? [];
          const activeGenId = resolveActiveGenerationId(
            shotGens,
            refs.activeVersionByShotId.get(shot.id)
          );

          const versions: StorageShotItem["versions"] = [];
          let sCurrentBytes = 0;
          let sCurrentCount = 0;
          let sHistBytes = 0;
          let sHistCount = 0;
          let sDiscBytes = 0;
          let sDiscCount = 0;
          let sImageBytes = 0;
          let sImageCount = 0;

          for (const g of shotGens) {
            if (!g.assetId) continue;
            const asset = assetById.get(g.assetId);
            if (!asset) continue;
            if (attributedAssetIds.has(asset.id)) continue;

            const vStatus: "current" | "historical" | "discarded" =
              g.discardedAt
                ? "discarded"
                : g.id === activeGenId
                  ? "current"
                  : "historical";

            attributedAssetIds.add(asset.id);

            if (versionStatus !== "all" && versionStatus !== vStatus) continue;
            if (!matchesTimePreset(asset.createdAt, time, nowMs)) continue;

            versions.push({
              generationId: g.id,
              assetId: asset.id,
              filename: asset.filename,
              size: asset.size,
              status: vStatus,
              generationStatus: g.status,
              createdAt: asset.createdAt,
            });

            if (vStatus === "current") {
              sCurrentBytes += asset.size;
              sCurrentCount += 1;
            } else if (vStatus === "historical") {
              sHistBytes += asset.size;
              sHistCount += 1;
            } else {
              sDiscBytes += asset.size;
              sDiscCount += 1;
            }
          }

          // Shot-linked keyframe / canvas images
          if (versionStatus === "all") {
            for (const imgAssetId of refs.shotImageAssetIds.get(shot.id) ?? []) {
              const asset = assetById.get(imgAssetId);
              if (!asset || attributedAssetIds.has(asset.id)) continue;
              attributedAssetIds.add(asset.id);
              if (!matchesTimePreset(asset.createdAt, time, nowMs)) continue;
              sImageBytes += asset.size;
              sImageCount += 1;
            }
          }

          versions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

          const sTotalBytes =
            sCurrentBytes + sHistBytes + sDiscBytes + sImageBytes;
          const sFileCount =
            sCurrentCount + sHistCount + sDiscCount + sImageCount;
          const sReclaimBytes = sHistBytes + sDiscBytes;
          const sReclaimCount = sHistCount + sDiscCount;

          if (sFileCount > 0 || (time === "all" && versionStatus === "all")) {
            shotItems.push({
              shotId: shot.id,
              shotName: shot.name,
              sortOrder: shot.sortOrder,
              totalBytes: sTotalBytes,
              fileCount: sFileCount,
              currentVideoBytes: sCurrentBytes,
              currentVideoCount: sCurrentCount,
              historicalVideoBytes: sHistBytes,
              historicalVideoCount: sHistCount,
              discardedVideoBytes: sDiscBytes,
              discardedVideoCount: sDiscCount,
              imageBytes: sImageBytes,
              imageCount: sImageCount,
              reclaimableBytes: sReclaimBytes,
              reclaimableCount: sReclaimCount,
              activeGenerationId: activeGenId,
              versions,
            });
          }

          epCurrentBytes += sCurrentBytes;
          epCurrentCount += sCurrentCount;
          epHistBytes += sHistBytes;
          epHistCount += sHistCount;
          epDiscBytes += sDiscBytes;
          epDiscCount += sDiscCount;
          epImageBytes += sImageBytes;
          epImageCount += sImageCount;
        }

        // Episode-level stitched exports & loose canvas/storyboard images
        if (versionStatus === "all") {
          for (const exportAssetId of refs.exportAssetIds) {
            const asset = assetById.get(exportAssetId);
            if (!asset || attributedAssetIds.has(asset.id)) continue;
            attributedAssetIds.add(asset.id);
            if (!matchesTimePreset(asset.createdAt, time, nowMs)) continue;
            epExportBytes += asset.size;
            epExportCount += 1;
          }
          for (const imgAssetId of refs.episodeImageAssetIds) {
            const asset = assetById.get(imgAssetId);
            if (!asset || attributedAssetIds.has(asset.id)) continue;
            attributedAssetIds.add(asset.id);
            if (!matchesTimePreset(asset.createdAt, time, nowMs)) continue;
            epImageBytes += asset.size;
            epImageCount += 1;
          }
        }

        epTotalBytes =
          epCurrentBytes +
          epHistBytes +
          epDiscBytes +
          epExportBytes +
          epImageBytes;
        epFileCount =
          epCurrentCount +
          epHistCount +
          epDiscCount +
          epExportCount +
          epImageCount;

        episodeItems.push({
          episodeId: ep.id,
          projectId: proj.id,
          episodeName: ep.name,
          archivedAt: ep.archivedAt,
          updatedAt: ep.updatedAt,
          totalBytes: epTotalBytes,
          fileCount: epFileCount,
          currentVideoBytes: epCurrentBytes,
          currentVideoCount: epCurrentCount,
          historicalVideoBytes: epHistBytes,
          historicalVideoCount: epHistCount,
          discardedVideoBytes: epDiscBytes,
          discardedVideoCount: epDiscCount,
          stitchedExportBytes: epExportBytes,
          stitchedExportCount: epExportCount,
          imageBytes: epImageBytes,
          imageCount: epImageCount,
          reclaimableBytes: epHistBytes + epDiscBytes,
          reclaimableCount: epHistCount + epDiscCount,
          shotCount: epShots.length,
          shots: shotItems,
        });
      }
    }

    // Project-level assets (scenes/props)
    let projAssetBytes = 0;
    let projAssetCount = 0;
    if (includeProjectAssets && versionStatus === "all") {
      for (const imgAssetId of projectAssetIdsByProject.get(proj.id) ?? []) {
        const asset = assetById.get(imgAssetId);
        if (!asset || attributedAssetIds.has(asset.id)) continue;
        attributedAssetIds.add(asset.id);
        if (!matchesTimePreset(asset.createdAt, time, nowMs)) continue;
        projAssetBytes += asset.size;
        projAssetCount += 1;
      }
    }

    episodeItems.sort((a, b) => b.totalBytes - a.totalBytes);

    let pCurrentBytes = 0;
    let pCurrentCount = 0;
    let pHistBytes = 0;
    let pHistCount = 0;
    let pDiscBytes = 0;
    let pDiscCount = 0;
    let pExportBytes = 0;
    let pExportCount = 0;
    let pImageBytes = 0;
    let pImageCount = 0;
    for (const ep of episodeItems) {
      pCurrentBytes += ep.currentVideoBytes;
      pCurrentCount += ep.currentVideoCount;
      pHistBytes += ep.historicalVideoBytes;
      pHistCount += ep.historicalVideoCount;
      pDiscBytes += ep.discardedVideoBytes;
      pDiscCount += ep.discardedVideoCount;
      pExportBytes += ep.stitchedExportBytes;
      pExportCount += ep.stitchedExportCount;
      pImageBytes += ep.imageBytes;
      pImageCount += ep.imageCount;
    }

    const pTotalBytes =
      pCurrentBytes +
      pHistBytes +
      pDiscBytes +
      pExportBytes +
      pImageBytes +
      projAssetBytes;
    const pFileCount =
      pCurrentCount +
      pHistCount +
      pDiscCount +
      pExportCount +
      pImageCount +
      projAssetCount;

    if (
      pFileCount > 0 ||
      (category === "all" && time === "all" && versionStatus === "all")
    ) {
      projectItems.push({
        projectId: proj.id,
        projectName: proj.name,
        archivedAt: proj.archivedAt,
        updatedAt: proj.updatedAt,
        totalBytes: pTotalBytes,
        fileCount: pFileCount,
        currentVideoBytes: pCurrentBytes,
        currentVideoCount: pCurrentCount,
        historicalVideoBytes: pHistBytes,
        historicalVideoCount: pHistCount,
        discardedVideoBytes: pDiscBytes,
        discardedVideoCount: pDiscCount,
        stitchedExportBytes: pExportBytes,
        stitchedExportCount: pExportCount,
        imageBytes: pImageBytes,
        imageCount: pImageCount,
        projectAssetBytes: projAssetBytes,
        projectAssetCount: projAssetCount,
        reclaimableBytes: pHistBytes + pDiscBytes,
        reclaimableCount: pHistCount + pDiscCount,
        episodeCount: episodeItems.length,
        episodes: episodeItems,
      });
    }
  }

  projectItems.sort((a, b) => b.totalBytes - a.totalBytes);

  // Global characters (never double-counted into projects)
  const characterItems: StorageCharacterItem[] = [];
  if (includeCharacters) {
    const imgsByChar = new Map<string, string[]>();
    for (const img of characterImageRows) {
      const list = imgsByChar.get(img.characterId) ?? [];
      list.push(img.assetId);
      imgsByChar.set(img.characterId, list);
    }

    for (const ch of characterRows) {
      let cBytes = 0;
      let cCount = 0;
      for (const imgAssetId of imgsByChar.get(ch.id) ?? []) {
        const asset = assetById.get(imgAssetId);
        if (!asset || attributedAssetIds.has(asset.id)) continue;
        attributedAssetIds.add(asset.id);
        if (!matchesTimePreset(asset.createdAt, time, nowMs)) continue;
        cBytes += asset.size;
        cCount += 1;
      }
      const usedBy = charUsedByProjects.get(ch.id) ?? [];
      if (cCount > 0 || time === "all") {
        characterItems.push({
          characterId: ch.id,
          characterName: ch.name,
          totalBytes: cBytes,
          fileCount: cCount,
          usedByProjects: usedBy,
          unused: usedBy.length === 0,
          updatedAt: ch.updatedAt,
        });
      }
    }
    characterItems.sort((a, b) => b.totalBytes - a.totalBytes);
  }

  // Orphans: DB assets with zero references anywhere + optional unindexed files in store
  const orphanResult = includeOrphans
    ? await collectOrphanAssets({
        assetRows,
        allReferencedAssetIds,
        scanStorageOrphans,
        time,
        nowMs,
      })
    : {
        orphans: [],
        dbOrphanBytes: 0,
        dbOrphanCount: 0,
        storageOrphanBytes: 0,
        storageOrphanCount: 0,
      };
  const {
    orphans,
    dbOrphanBytes,
    dbOrphanCount,
    storageOrphanBytes,
    storageOrphanCount,
  } = orphanResult;

  // Roll up summary
  let projectBytes = 0;
  let projectFileCount = 0;
  let projectAssetBytes = 0;
  let projectAssetFileCount = 0;
  let currentVideoBytes = 0;
  let currentVideoCount = 0;
  let historicalVideoBytes = 0;
  let historicalVideoCount = 0;
  let discardedVideoBytes = 0;
  let discardedVideoCount = 0;
  let imageAndExportBytes = 0;
  let imageAndExportCount = 0;

  for (const p of projectItems) {
    projectBytes += p.totalBytes;
    projectFileCount += p.fileCount;
    projectAssetBytes += p.projectAssetBytes;
    projectAssetFileCount += p.projectAssetCount;
    currentVideoBytes += p.currentVideoBytes;
    currentVideoCount += p.currentVideoCount;
    historicalVideoBytes += p.historicalVideoBytes;
    historicalVideoCount += p.historicalVideoCount;
    discardedVideoBytes += p.discardedVideoBytes;
    discardedVideoCount += p.discardedVideoCount;
    imageAndExportBytes +=
      p.imageBytes + p.stitchedExportBytes + p.projectAssetBytes;
    imageAndExportCount +=
      p.imageCount + p.stitchedExportCount + p.projectAssetCount;
  }

  let characterBytes = 0;
  let characterFileCount = 0;
  for (const c of characterItems) {
    characterBytes += c.totalBytes;
    characterFileCount += c.fileCount;
  }
  imageAndExportBytes += characterBytes;
  imageAndExportCount += characterFileCount;

  const orphanBytes = dbOrphanBytes + storageOrphanBytes;
  const orphanFileCount = dbOrphanCount + storageOrphanCount;

  const summary: StorageSummary = {
    totalBytes: projectBytes + characterBytes + orphanBytes,
    fileCount: projectFileCount + characterFileCount + orphanFileCount,
    projectBytes,
    projectFileCount,
    projectAssetBytes,
    projectAssetFileCount,
    characterBytes,
    characterFileCount,
    orphanBytes,
    orphanFileCount,
    dbOrphanBytes,
    dbOrphanCount,
    storageOrphanBytes,
    storageOrphanCount,
    currentVideoBytes,
    currentVideoCount,
    historicalVideoBytes,
    historicalVideoCount,
    discardedVideoBytes,
    discardedVideoCount,
    imageAndExportBytes,
    imageAndExportCount,
    reclaimableBytes: historicalVideoBytes + discardedVideoBytes + orphanBytes,
    reclaimableCount:
      historicalVideoCount + discardedVideoCount + orphanFileCount,
  };

  const aux: StorageAuxStats = {
    dbDriver: dbCfg.driver,
    assetDriver: assetCfg.driver,
    ...(assetCfg.driver === "s3"
      ? { s3Bucket: assetCfg.bucket, s3Prefix: assetCfg.prefix }
      : {}),
    dbBytes: dbCfg.driver === "local" ? getLocalDbBytes(dbCfg.dbPath) : null,
    localCacheBytes:
      assetCfg.driver === "s3" ? getDirTotalBytes(assetCfg.cacheDir) : null,
    storageOrphanScanned: scanStorageOrphans,
  };

  // Suppress unused variable warning for projectById
  void projectById;

  return {
    generatedAt: now.toISOString(),
    filters: {
      time,
      archive,
      category,
      versionStatus,
      scanStorageOrphans,
    },
    aux,
    summary,
    projects: projectItems,
    characters: characterItems,
    orphans,
  };
}
