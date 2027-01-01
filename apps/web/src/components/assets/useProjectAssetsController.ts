import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildGeminiProjectAssetsBatchPrompt,
  buildGeminiSingleProjectAssetPrompt,
  describeAspectRatio,
  resolveDefaults,
  type Project,
  type ProjectAsset,
  type ProjectAssetKind,
} from "@storyloom/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { api, getApiErrorMessage } from "@/lib/api";
import {
  showPasteErrorToast,
  showPasteUndoToast,
} from "@/lib/pasteWithUndo";

export type AssetImageStatusFilter = "all" | "missing" | "ready";

export const PROJECT_ASSET_KIND_OPTIONS: ProjectAssetKind[] = [
  "scene",
  "prop",
  "element",
];

export function useProjectAssetsController(project: Project, enabled = true) {
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();

  const [filterKind, setFilterKind] = useState<"all" | ProjectAssetKind>("all");
  const [filterImageStatus, setFilterImageStatus] =
    useState<AssetImageStatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savedVisible, setSavedVisible] = useState(false);

  const savedTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const flashSaved = useCallback(() => {
    setSavedVisible(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedVisible(false);
      savedTimerRef.current = null;
    }, 2000);
  }, []);

  const markCopied = useCallback((key: string) => {
    setCopiedKey(key);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
      copiedTimerRef.current = null;
    }, 1800);
  }, []);

  const resolved = resolveDefaults(project, null);
  const targetAspect = useMemo(
    () => ({ width: resolved.width, height: resolved.height }),
    [resolved.width, resolved.height]
  );
  const targetAspectInfo = useMemo(
    () => describeAspectRatio(targetAspect.width, targetAspect.height),
    [targetAspect]
  );

  const assetsQuery = useQuery({
    queryKey: ["projectAssets", project.id],
    queryFn: () => api.projectAssets.list(project.id),
    enabled,
  });

  const assets = useMemo(() => assetsQuery.data ?? [], [assetsQuery.data]);

  const kindCounts = useMemo(() => {
    const counts: Record<"all" | ProjectAssetKind, number> = {
      all: assets.length,
      scene: 0,
      prop: 0,
      element: 0,
    };
    for (const a of assets) {
      counts[a.kind] += 1;
    }
    return counts;
  }, [assets]);

  const missingAssets = useMemo(
    () => assets.filter((a) => a.images.length === 0),
    [assets]
  );

  const readyCount = assets.length - missingAssets.length;

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((a) => {
      if (filterKind !== "all" && a.kind !== filterKind) return false;
      if (filterImageStatus === "missing" && a.images.length > 0) return false;
      if (filterImageStatus === "ready" && a.images.length === 0) return false;
      if (q) {
        const haystack =
          `${a.name}\n${a.description}\n${a.imagePrompt}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [assets, filterKind, filterImageStatus, searchQuery]);

  const activeAsset = useMemo(
    () =>
      filteredAssets.find((a) => a.id === selectedId) ??
      filteredAssets[0] ??
      null,
    [filteredAssets, selectedId]
  );

  const styleContext = useMemo(
    () =>
      [project.stylePrefix.trim(), project.styleSuffix.trim()]
        .filter(Boolean)
        .join("，"),
    [project.stylePrefix, project.styleSuffix]
  );

  const invalidate = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: ["projectAssets", project.id],
    });
  }, [project.id, queryClient]);

  const createAsset = useCallback(
    async (input: {
      kind: ProjectAssetKind;
      name: string;
      description: string;
      imagePrompt: string;
    }) => {
      const created = await api.projectAssets.create(project.id, input);
      await invalidate();
      setFilterKind("all");
      setFilterImageStatus("all");
      setSearchQuery("");
      setSelectedId(created.id);
      toast.add({ type: "success", title: `已新增素材「${created.name}」` });
      return created;
    },
    [invalidate, project.id]
  );

  const updateAsset = useCallback(
    async (
      asset: ProjectAsset,
      patch: {
        kind?: ProjectAssetKind;
        name?: string;
        description?: string;
        imagePrompt?: string;
      }
    ) => {
      try {
        await api.projectAssets.update(asset.id, patch);
        await invalidate();
        flashSaved();
      } catch (err) {
        toast.add({
          type: "error",
          title: "保存素材失败",
          description: getApiErrorMessage(err),
        });
      }
    },
    [flashSaved, invalidate]
  );

  const deleteAsset = useCallback(
    async (asset: ProjectAsset) => {
      const ok = await confirm({
        title: "删除项目素材",
        description: `确定删除「${asset.name}」及其全部设定图吗？此操作不可撤销。`,
        confirmLabel: "确认删除",
      });
      if (!ok) return;
      try {
        await api.projectAssets.delete(asset.id);
        if (selectedId === asset.id) setSelectedId(null);
        await invalidate();
        toast.add({ type: "success", title: `已删除「${asset.name}」` });
      } catch (err) {
        toast.add({
          type: "error",
          title: "删除失败",
          description: getApiErrorMessage(err),
        });
      }
    },
    [confirm, invalidate, selectedId]
  );

  const uploadImages = useCallback(
    async (
      assetId: string,
      files: File[],
      options?: { isPaste?: boolean }
    ) => {
      if (files.length === 0) return;
      const prevAsset = assets.find((a) => a.id === assetId);
      const prevDefaultId = prevAsset?.images.find((i) => i.isDefault)?.id;
      setUploading(true);
      try {
        const createdIds: string[] = [];
        for (let i = 0; i < files.length; i++) {
          const created = await api.projectAssets.uploadImage(
            assetId,
            files[i],
            { setDefault: i === files.length - 1 }
          );
          createdIds.push(created.id);
        }
        await invalidate();
        if (options?.isPaste) {
          showPasteUndoToast({
            key: `project-asset:${assetId}`,
            count: createdIds.length,
            kind: "image",
            undo: async () => {
              for (const imgId of createdIds) {
                await api.projectAssets.deleteImage(assetId, imgId);
              }
              if (prevDefaultId) {
                await api.projectAssets.updateImage(assetId, prevDefaultId, {
                  isDefault: true,
                });
              }
              await invalidate();
            },
          });
        } else {
          toast.add({
            type: "success",
            title:
              files.length === 1
                ? "已上传设定图并设为默认主图"
                : `已上传 ${files.length} 张设定图`,
          });
        }
      } catch (err) {
        if (options?.isPaste) {
          showPasteErrorToast(err, "粘贴图片失败");
        } else {
          toast.add({
            type: "error",
            title: "上传设定图失败",
            description: getApiErrorMessage(err),
          });
        }
      } finally {
        setUploading(false);
      }
    },
    [assets, invalidate]
  );

  const setDefaultImage = useCallback(
    async (assetId: string, imageId: string) => {
      try {
        await api.projectAssets.updateImage(assetId, imageId, {
          isDefault: true,
        });
        await invalidate();
        flashSaved();
      } catch (err) {
        toast.add({
          type: "error",
          title: "切换默认主图失败",
          description: getApiErrorMessage(err),
        });
      }
    },
    [flashSaved, invalidate]
  );

  const deleteImage = useCallback(
    async (assetId: string, imageId: string) => {
      try {
        await api.projectAssets.deleteImage(assetId, imageId);
        await invalidate();
      } catch (err) {
        toast.add({
          type: "error",
          title: "删除图片失败",
          description: getApiErrorMessage(err),
        });
      }
    },
    [invalidate]
  );

  const copyBatchMissing = useCallback(async () => {
    const target = missingAssets.length > 0 ? missingAssets : assets;
    if (target.length === 0) return;
    const text = buildGeminiProjectAssetsBatchPrompt(
      target,
      styleContext,
      project.description,
      targetAspect
    );
    await navigator.clipboard.writeText(text);
    markCopied("__batch__");
    toast.add({
      type: "success",
      title: `已复制 ${target.length} 个素材的 Gemini 批量出图 Prompt`,
    });
  }, [assets, markCopied, missingAssets, project.description, styleContext, targetAspect]);

  const copySinglePrompt = useCallback(
    async (asset: ProjectAsset) => {
      const text = buildGeminiSingleProjectAssetPrompt(
        asset,
        styleContext,
        project.description,
        targetAspect
      );
      await navigator.clipboard.writeText(text);
      markCopied(asset.id);
    },
    [markCopied, project.description, styleContext, targetAspect]
  );

  return {
    assetsQuery,
    assets,
    filteredAssets,
    activeAsset,
    missingAssets,
    readyCount,
    kindCounts,
    targetAspect,
    targetAspectInfo,
    filterKind,
    setFilterKind,
    filterImageStatus,
    setFilterImageStatus,
    searchQuery,
    setSearchQuery,
    selectedId,
    setSelectedId,
    uploading,
    copiedKey,
    savedVisible,
    confirmDialog,
    createAsset,
    updateAsset,
    deleteAsset,
    uploadImages,
    setDefaultImage,
    deleteImage,
    copyBatchMissing,
    copySinglePrompt,
  };
}
