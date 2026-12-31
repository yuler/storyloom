import { useEffect, useMemo, useState } from "react";
import {
  flattenStoryboardKeyframeSlots,
  resolveEpisodeGeminiRefs,
  type Character,
  type CharacterStyling,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type GenerationView,
  type Project,
  type ProjectAsset,
  type StoryboardKeyframeStrategy,
  type StoryboardLongTakeStrategy,
  type StoryboardModeStrategy,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/toast";
import { api, getApiErrorMessage, type EpisodeDetail } from "@/lib/api";
import { showPasteErrorToast } from "@/lib/pasteWithUndo";

interface UseStoryboardPlannerStateParams {
  project: Project;
  episode: EpisodeDetail;
  shotPlans: StoryboardShotPlan[];
  charactersById: ReadonlyMap<string, Character>;
  generationsByShotId: Map<string, GenerationView[]>;
  canvasCharacterIds: string[];
  confirm: (options: {
    title: string;
    description: string;
    confirmLabel?: string;
    destructive?: boolean;
  }) => Promise<boolean>;
  onGenerateStoryboard: (data: {
    story: string;
    durationSec?: number | null;
    shotCount?: number | null;
    modeStrategy: StoryboardModeStrategy;
    keyframeStrategy?: StoryboardKeyframeStrategy;
    longTakeStrategy?: StoryboardLongTakeStrategy;
    characterIds: string[];
    characterStylingMap?: Record<string, CharacterStyling>;
    projectAssetIds?: string[];
    styleHint: string;
  }) => Promise<unknown>;
  onSaveStoryboard: (storyboard: EpisodeStoryboard) => Promise<EpisodeStoryboard>;
  onUpdateShotPlan: (
    shotId: string,
    patch: Partial<StoryboardShotPlan>
  ) => Promise<void>;
  onDeleteShot: (shotId: string) => Promise<void>;
  onUploadShotImage: (
    shotId: string,
    file: File,
    frameRole?: FrameAnchorRole,
    framePosition?: number,
    options?: { isPaste?: boolean }
  ) => Promise<void>;
  onClearShotImage: (
    shotId: string,
    frameRole?: FrameAnchorRole
  ) => Promise<void>;
  onBatchUploadImages: (files: File[]) => Promise<void>;
}

export function useStoryboardPlannerState({
  project,
  episode,
  shotPlans,
  charactersById,
  generationsByShotId,
  canvasCharacterIds,
  confirm,
  onGenerateStoryboard,
  onSaveStoryboard,
  onUpdateShotPlan,
  onDeleteShot,
  onUploadShotImage,
  onClearShotImage,
  onBatchUploadImages,
}: UseStoryboardPlannerStateParams) {
  const storyboard = episode.storyboard ?? null;
  const queryClient = useQueryClient();

  const projectAssetsQuery = useQuery({
    queryKey: ["projectAssets", project.id],
    queryFn: () => api.projectAssets.list(project.id),
  });
  const allProjectAssets = projectAssetsQuery.data ?? [];
  const projectAssetsById = useMemo(
    () => new Map<string, ProjectAsset>(allProjectAssets.map((a) => [a.id, a])),
    [allProjectAssets]
  );

  const [story, setStory] = useState(storyboard?.story ?? "");
  const [durationStr, setDurationStr] = useState(
    storyboard?.durationSec != null ? String(storyboard.durationSec) : ""
  );
  const [shotCountStr, setShotCountStr] = useState(
    storyboard?.shotCount != null ? String(storyboard.shotCount) : ""
  );
  const [modeStrategy, setModeStrategy] = useState<StoryboardModeStrategy>(
    storyboard?.modeStrategy ?? "i2v"
  );
  const [keyframeStrategy, setKeyframeStrategy] =
    useState<StoryboardKeyframeStrategy>(
      storyboard?.keyframeStrategy ?? "balanced"
    );
  const [longTakeStrategy, setLongTakeStrategy] =
    useState<StoryboardLongTakeStrategy>(
      storyboard?.longTakeStrategy ?? "auto"
    );
  const [styleHint, setStyleHint] = useState(storyboard?.styleHint ?? "");

  const defaultCharIds = useMemo(() => {
    if (storyboard) return storyboard.characterIds;
    const castIds = (project.cast ?? [])
      .map((m) => m.characterId)
      .filter((id) => charactersById.has(id));
    return castIds.length > 0 ? castIds : canvasCharacterIds;
  }, [storyboard, project.cast, charactersById, canvasCharacterIds]);

  const [selectedCharIds, setSelectedCharIds] =
    useState<string[]>(defaultCharIds);
  const [characterStylingMap, setCharacterStylingMap] = useState<
    Record<string, CharacterStyling>
  >(storyboard?.characterStylingMap ?? {});
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>(
    storyboard?.projectAssetIds ?? []
  );
  const [extractingAssets, setExtractingAssets] = useState(false);
  const [uploadingAssetId, setUploadingAssetId] = useState<string | null>(null);
  const [formExpanded, setFormExpanded] = useState(shotPlans.length === 0);
  const [generating, setGenerating] = useState(false);
  const [batchUploading, setBatchUploading] = useState(false);
  const [uploadingShotId, setUploadingShotId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStory(storyboard?.story ?? "");
    setDurationStr(
      storyboard?.durationSec != null ? String(storyboard.durationSec) : ""
    );
    setShotCountStr(
      storyboard?.shotCount != null ? String(storyboard.shotCount) : ""
    );
    setModeStrategy(storyboard?.modeStrategy ?? "i2v");
    setKeyframeStrategy(storyboard?.keyframeStrategy ?? "balanced");
    setLongTakeStrategy(storyboard?.longTakeStrategy ?? "auto");
    setStyleHint(storyboard?.styleHint ?? "");
    setSelectedCharIds(defaultCharIds);
    setCharacterStylingMap(storyboard?.characterStylingMap ?? {});
    setSelectedAssetIds(storyboard?.projectAssetIds ?? []);
    setError(null);
  }, [episode.id, storyboard?.updatedAt]);

  useEffect(() => {
    setFormExpanded(shotPlans.length === 0);
  }, [episode.id]);

  const styleContext = useMemo(
    () =>
      [project.stylePrefix.trim(), styleHint.trim(), project.styleSuffix.trim()]
        .filter(Boolean)
        .join("，"),
    [project.stylePrefix, project.styleSuffix, styleHint]
  );

  const shots = shotPlans;
  const i2vShots = shots.filter((s) => (s.mode ?? "i2v") !== "ref2va");
  const ref2vaCount = shots.length - i2vShots.length;
  const keyframeSlots = flattenStoryboardKeyframeSlots(i2vShots);
  const uploadedCount = keyframeSlots.filter((s) =>
    Boolean(s.keyframe.assetUrl)
  ).length;
  const totalKeyframeCount = keyframeSlots.length;
  const plannedTotalSec =
    Math.round(shots.reduce((sum, s) => sum + s.durationSec, 0) * 10) / 10;

  const effectiveStoryboard = useMemo<EpisodeStoryboard>(() => {
    const parsedDuration = durationStr.trim()
      ? Number.parseFloat(durationStr.trim())
      : null;
    const parsedCount = shotCountStr.trim()
      ? Number.parseInt(shotCountStr.trim(), 10)
      : null;
    return {
      story,
      durationSec:
        parsedDuration !== null &&
        Number.isFinite(parsedDuration) &&
        parsedDuration > 0
          ? parsedDuration
          : null,
      shotCount:
        parsedCount !== null &&
        Number.isFinite(parsedCount) &&
        parsedCount > 0
          ? parsedCount
          : null,
      modeStrategy,
      keyframeStrategy,
      longTakeStrategy,
      characterIds: selectedCharIds,
      characterImageMap: storyboard?.characterImageMap ?? {},
      characterStylingMap,
      projectAssetIds: selectedAssetIds,
      projectAssetImageMap: storyboard?.projectAssetImageMap ?? {},
      styleHint,
      shots,
      updatedAt: storyboard?.updatedAt ?? new Date().toISOString(),
    };
  }, [
    story,
    durationStr,
    shotCountStr,
    modeStrategy,
    keyframeStrategy,
    longTakeStrategy,
    selectedCharIds,
    storyboard?.characterImageMap,
    storyboard?.projectAssetImageMap,
    storyboard?.updatedAt,
    characterStylingMap,
    selectedAssetIds,
    styleHint,
    shots,
  ]);

  const episodeGemini = useMemo(
    () =>
      resolveEpisodeGeminiRefs(
        effectiveStoryboard,
        charactersById,
        project.cast,
        projectAssetsById
      ),
    [effectiveStoryboard, charactersById, project.cast, projectAssetsById]
  );

  const toggleCharacter = (id: string) => {
    setSelectedCharIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleGenerate = async () => {
    if (!story.trim()) {
      setError("请先填写故事概要");
      return;
    }
    const parsedDuration = durationStr.trim()
      ? Number.parseFloat(durationStr.trim())
      : null;
    if (
      parsedDuration !== null &&
      (!Number.isFinite(parsedDuration) ||
        parsedDuration <= 0 ||
        parsedDuration > 600)
    ) {
      setError("目标总时长需为 1~600 秒的数字，或留空由 AI 决定");
      return;
    }
    const parsedCount = shotCountStr.trim()
      ? Number.parseInt(shotCountStr.trim(), 10)
      : null;
    if (
      parsedCount !== null &&
      (!Number.isFinite(parsedCount) || parsedCount <= 0 || parsedCount > 50)
    ) {
      setError("分镜数需为 1~50 的整数，或留空由 AI 决定");
      return;
    }

    if (shots.length > 0) {
      const renderedCount = shots.filter((s) =>
        (generationsByShotId.get(s.id) ?? []).some(
          (g) => g.status === "done" && !g.discardedAt
        )
      ).length;
      const replaceCount = shots.length - renderedCount;
      const lines = [
        `当前分集已有 ${shots.length} 个分镜：`,
        replaceCount > 0
          ? `• ${replaceCount} 个未出片分镜（含提示词、关键帧与画布节点）将被清空并重新生成`
          : "• 所有分镜均已有成片视频，本次仅会追加新分镜或更新规划",
        ...(renderedCount > 0
          ? [`• ${renderedCount} 个已出片分镜及其视频将被保留`]
          : []),
        "此操作会直接覆盖画布上的未出片分镜，不可撤销。确定要重新生成吗？",
      ];
      const ok = await confirm({
        title: "确认重新生成分镜方案？",
        description: lines.join("\n"),
        confirmLabel: "确认重新生成",
        destructive: true,
      });
      if (!ok) return;
    }

    setError(null);
    setGenerating(true);
    try {
      await onGenerateStoryboard({
        story: story.trim(),
        durationSec: parsedDuration,
        shotCount: parsedCount,
        modeStrategy,
        keyframeStrategy,
        longTakeStrategy,
        characterIds: selectedCharIds,
        characterStylingMap,
        projectAssetIds: selectedAssetIds,
        styleHint: styleHint.trim(),
      });
      setFormExpanded(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 分镜生成失败");
    } finally {
      setGenerating(false);
    }
  };

  const handleExtractProjectAssets = async () => {
    setError(null);
    setExtractingAssets(true);
    try {
      const res = await api.episodes.extractProjectAssets(episode.id, {
        story: story.trim() || undefined,
        styleHint: styleHint.trim() || undefined,
      });
      setSelectedAssetIds(res.episodeProjectAssetIds);
      await queryClient.invalidateQueries({
        queryKey: ["projectAssets", project.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["episode", episode.id],
      });
      toast.add({
        type: "success",
        title: `已提取项目素材`,
        description: `新增 ${res.createdAssets.length} 个，复用 ${res.reusedAssetIds.length} 个`,
      });
    } catch (err) {
      toast.add({
        type: "error",
        title: "AI 提取素材失败",
        description: getApiErrorMessage(err),
      });
    } finally {
      setExtractingAssets(false);
    }
  };

  const handleUploadProjectAssetImage = async (assetId: string, file: File) => {
    setUploadingAssetId(assetId);
    try {
      await api.projectAssets.uploadImage(assetId, file, { setDefault: true });
      await queryClient.invalidateQueries({
        queryKey: ["projectAssets", project.id],
      });
      toast.add({ type: "success", title: "已上传素材设定图" });
    } catch (err) {
      toast.add({
        type: "error",
        title: "上传素材图失败",
        description: getApiErrorMessage(err),
      });
    } finally {
      setUploadingAssetId(null);
    }
  };

  const handleSaveStory = () => {
    if (story === (storyboard?.story ?? "")) return;
    const next: EpisodeStoryboard = {
      ...effectiveStoryboard,
      shots: [],
      updatedAt: new Date().toISOString(),
    };
    void onSaveStoryboard(next).catch((err) => {
      setError(err instanceof Error ? err.message : "保存故事概要失败");
    });
  };

  const handleChangeCharacterStyling = (
    characterId: string,
    patch: Partial<CharacterStyling>
  ) => {
    const nextMap: Record<string, CharacterStyling> = {
      ...characterStylingMap,
      [characterId]: {
        ...(characterStylingMap[characterId] ?? {}),
        ...patch,
      },
    };
    setCharacterStylingMap(nextMap);

    const next: EpisodeStoryboard = {
      ...effectiveStoryboard,
      characterStylingMap: nextMap,
      shots: [],
      updatedAt: new Date().toISOString(),
    };
    void onSaveStoryboard(next).catch((err) => {
      setError(err instanceof Error ? err.message : "保存角色造型失败");
    });
  };

  const handleUpdateShotPlan = (
    shotId: string,
    patch: Partial<StoryboardShotPlan>
  ) => {
    void onUpdateShotPlan(shotId, patch).catch((err) => {
      setError(err instanceof Error ? err.message : "保存分镜失败");
    });
  };

  const handleDeleteShot = async (shot: StoryboardShotPlan) => {
    const ok = await confirm({
      title: "删除镜头",
      description: `确定要删除「镜 ${shot.order}：${shot.title}」及其画布节点和生成记录吗？此操作不可撤销。`,
      confirmLabel: "确认删除",
    });
    if (!ok) return;
    await onDeleteShot(shot.id);
  };

  const handleSingleUpload = async (
    shotId: string,
    file: File,
    frameRole: FrameAnchorRole = "first",
    framePosition?: number,
    options?: { isPaste?: boolean }
  ) => {
    const slotKey = `${shotId}::${frameRole}`;
    setError(null);
    setUploadingShotId(slotKey);
    try {
      await onUploadShotImage(shotId, file, frameRole, framePosition, options);
    } catch (err) {
      if (options?.isPaste) {
        showPasteErrorToast(err, "粘贴图片失败");
      } else {
        setError(err instanceof Error ? err.message : "上传关键帧图失败");
      }
    } finally {
      setUploadingShotId(null);
    }
  };

  const handleClearShotImage = (
    shotId: string,
    frameRole?: FrameAnchorRole
  ) => {
    void onClearShotImage(shotId, frameRole).catch((err) => {
      setError(err instanceof Error ? err.message : "清除关键帧图失败");
    });
  };

  const handleBatchUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setError(null);
    setBatchUploading(true);
    try {
      await onBatchUploadImages(files);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "批量上传首帧图失败";
      setError(msg);
      throw err;
    } finally {
      setBatchUploading(false);
    }
  };

  return {
    storyboard,
    allProjectAssets,
    projectAssetsById,
    story,
    setStory,
    durationStr,
    setDurationStr,
    shotCountStr,
    setShotCountStr,
    modeStrategy,
    setModeStrategy,
    keyframeStrategy,
    setKeyframeStrategy,
    longTakeStrategy,
    setLongTakeStrategy,
    styleHint,
    setStyleHint,
    selectedCharIds,
    setSelectedCharIds,
    characterStylingMap,
    extractingAssets,
    uploadingAssetId,
    formExpanded,
    setFormExpanded,
    generating,
    batchUploading,
    uploadingShotId,
    error,
    setError,
    styleContext,
    shots,
    i2vShots,
    ref2vaCount,
    uploadedCount,
    totalKeyframeCount,
    plannedTotalSec,
    effectiveStoryboard,
    episodeGemini,
    toggleCharacter,
    handleGenerate,
    handleSaveStory,
    handleExtractProjectAssets,
    handleUploadProjectAssetImage,
    handleChangeCharacterStyling,
    handleUpdateShotPlan,
    handleDeleteShot,
    handleSingleUpload,
    handleClearShotImage,
    handleBatchUploadFiles,
  };
}
