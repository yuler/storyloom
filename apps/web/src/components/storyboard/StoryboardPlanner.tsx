import { useEffect, useMemo, useState } from "react";
import {
  buildGeminiProjectAssetsBatchPrompt,
  buildGeminiShotCopy,
  buildGeminiStoryboardCopyAll,
  flattenStoryboardKeyframeSlots,
  resolveDefaults,
  resolveEpisodeGeminiRefs,
  resolveShotKeyframes,
  resolveStoryboardCharacterRefs,
  resolveStoryboardProjectAssetRefs,
  type Character,
  type CharacterStyling,
  type EnqueueFilter,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type GenerationView,
  type Project,
  type ProjectAsset,
  type StoryboardGeminiImageSlot,
  type StoryboardKeyframeStrategy,
  type StoryboardModeStrategy,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  Clapperboard,
  Copy,
  FileText,
  Film,
  Image as ImageIcon,
  Images,
  LayoutGrid,
  ListOrdered,
  Loader2,
  Plus,
  Settings2,
  Sparkles,
} from "lucide-react";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { BatchEnqueueButton } from "@/components/shared/BatchEnqueueButton";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "@/components/ui/toast";
import { api, getApiErrorMessage, type EpisodeDetail } from "@/lib/api";
import { copySingleImageToClipboard } from "@/lib/characterSheet";
import { ProjectAssetsDialog } from "@/components/ProjectAssetsDialog";
import { ProjectCharacterPickerDialog } from "@/components/ProjectCharacterPickerDialog";
import { StoryboardBackfillDialog } from "./StoryboardBackfillDialog";
import {
  StoryboardCharacterBar,
  type StoryboardPreviewImage,
} from "./StoryboardCharacterBar";
import { StoryboardFormSidebar } from "./StoryboardFormSidebar";
import { StoryboardImagePreviewDialog } from "./StoryboardImagePreviewDialog";
import { StoryboardProjectAssetBar } from "./StoryboardProjectAssetBar";
import { StoryboardShotCard } from "./StoryboardShotCard";

interface StoryboardPlannerProps {
  project: Project;
  episode: EpisodeDetail;
  shotPlans: StoryboardShotPlan[];
  characters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  generationsByShotId: Map<string, GenerationView[]>;
  canvasCharacterIds: string[];
  textModelConfigured: boolean;
  onBackToCanvas: () => void;
  onOpenPolish: () => void;
  onInspectEpisode: () => void;
  onOpenStitch: () => void;
  onGenerateStoryboard: (data: {
    story: string;
    durationSec?: number | null;
    shotCount?: number | null;
    modeStrategy: StoryboardModeStrategy;
    keyframeStrategy?: StoryboardKeyframeStrategy;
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
  onAddShot: () => Promise<void>;
  onDeleteShot: (shotId: string) => Promise<void>;
  onMoveShot: (shotId: string, direction: "up" | "down") => Promise<void>;
  onUploadShotImage: (
    shotId: string,
    file: File,
    frameRole?: FrameAnchorRole,
    framePosition?: number
  ) => Promise<void>;
  onClearShotImage: (
    shotId: string,
    frameRole?: FrameAnchorRole
  ) => Promise<void>;
  onBatchUploadImages: (files: File[]) => Promise<void>;
  onEnqueueEpisode: (filter: EnqueueFilter) => void;
  onAddProjectCharacters: (
    projectId: string,
    characterIds: string[]
  ) => Promise<void>;
  onCreateCharacter: (data: {
    name: string;
    summary?: string;
    description?: string;
    projectId?: string;
  }) => Promise<Character>;
}

export function StoryboardPlanner({
  project,
  episode,
  shotPlans,
  characters,
  charactersById,
  generationsByShotId,
  canvasCharacterIds,
  textModelConfigured,
  onBackToCanvas,
  onOpenPolish,
  onInspectEpisode,
  onOpenStitch,
  onGenerateStoryboard,
  onSaveStoryboard,
  onUpdateShotPlan,
  onAddShot,
  onDeleteShot,
  onMoveShot,
  onUploadShotImage,
  onClearShotImage,
  onBatchUploadImages,
  onEnqueueEpisode,
  onAddProjectCharacters,
  onCreateCharacter,
}: StoryboardPlannerProps) {
  const storyboard = episode.storyboard ?? null;
  const resolved = resolveDefaults(project, episode);
  const targetAspect = { width: resolved.width, height: resolved.height };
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
      storyboard?.keyframeStrategy ?? "rich"
    );
  const [styleHint, setStyleHint] = useState(storyboard?.styleHint ?? "");
  const defaultCharIds = useMemo(() => {
    if (storyboard) return storyboard.characterIds;
    const castIds = (project.cast ?? [])
      .map((m) => m.characterId)
      .filter((id) => charactersById.has(id));
    return castIds.length > 0 ? castIds : canvasCharacterIds;
  }, [storyboard, project.cast, charactersById, canvasCharacterIds]);

  const [selectedCharIds, setSelectedCharIds] = useState<string[]>(
    defaultCharIds
  );
  const [characterStylingMap, setCharacterStylingMap] = useState<
    Record<string, CharacterStyling>
  >(storyboard?.characterStylingMap ?? {});
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>(
    storyboard?.projectAssetIds ?? []
  );
  const [assetsDialogOpen, setAssetsDialogOpen] = useState(false);
  const [charPickerOpen, setCharPickerOpen] = useState(false);
  const [refsCollapsed, setRefsCollapsed] = usePersistedBool(
    "storyloom:storyboardRefsCollapsed",
    false
  );
  const toggleRefsCollapsed = () => setRefsCollapsed((v) => !v);
  const [extractingAssets, setExtractingAssets] = useState(false);
  const [uploadingAssetId, setUploadingAssetId] = useState<string | null>(null);
  const [formExpanded, setFormExpanded] = useState(shotPlans.length === 0);
  const [previewImage, setPreviewImage] =
    useState<StoryboardPreviewImage | null>(null);

  const [generating, setGenerating] = useState(false);
  const [batchUploading, setBatchUploading] = useState(false);
  const [uploadingShotId, setUploadingShotId] = useState<string | null>(null);
  const [backfillDialogOpen, setBackfillDialogOpen] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyCopyKey, setBusyCopyKey] = useState<string | null>(null);

  useEffect(() => {
    setStory(storyboard?.story ?? "");
    setDurationStr(
      storyboard?.durationSec != null ? String(storyboard.durationSec) : ""
    );
    setShotCountStr(
      storyboard?.shotCount != null ? String(storyboard.shotCount) : ""
    );
    setModeStrategy(storyboard?.modeStrategy ?? "i2v");
    setKeyframeStrategy(storyboard?.keyframeStrategy ?? "rich");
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

  const effectiveStoryboard = useMemo<EpisodeStoryboard>(
    () => {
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
        characterIds: selectedCharIds,
        characterImageMap: storyboard?.characterImageMap ?? {},
        characterStylingMap,
        projectAssetIds: selectedAssetIds,
        projectAssetImageMap: storyboard?.projectAssetImageMap ?? {},
        styleHint,
        shots,
        updatedAt: storyboard?.updatedAt ?? new Date().toISOString(),
      };
    },
    [
      story,
      durationStr,
      shotCountStr,
      modeStrategy,
      keyframeStrategy,
      selectedCharIds,
      storyboard?.characterImageMap,
      storyboard?.projectAssetImageMap,
      storyboard?.updatedAt,
      characterStylingMap,
      selectedAssetIds,
      styleHint,
      shots,
    ]
  );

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

  const markCopied = (key: string) => {
    setCopiedKey(key);
    setTimeout(
      () => setCopiedKey((prev) => (prev === key ? null : prev)),
      1800
    );
  };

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
      const ok = await confirm({
        title: "重新生成分镜",
        description: `当前分集已有 ${shots.length} 个镜头。重新生成将保留已有视频的镜头，替换其余未出片镜头并实时更新画布。确定继续吗？`,
        confirmLabel: "确认重新生成",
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

  const copyText = async (key: string, text: string) => {
    setError(null);
    try {
      await navigator.clipboard.writeText(text);
      markCopied(key);
    } catch {
      toast.add({
        type: "error",
        title: "复制失败",
        description: "请检查浏览器剪贴板权限",
      });
    }
  };

  const handleCopyAllPrompt = () => {
    if (i2vShots.length === 0) return;
    const text = buildGeminiStoryboardCopyAll(
      effectiveStoryboard,
      charactersById,
      styleContext,
      project.cast,
      projectAssetsById,
      targetAspect
    );
    if (!text) return;
    void copyText("__all__", text);
  };

  const handleToggleProjectAsset = (assetId: string) => {
    const nextIds = selectedAssetIds.includes(assetId)
      ? selectedAssetIds.filter((id) => id !== assetId)
      : [...selectedAssetIds, assetId];
    setSelectedAssetIds(nextIds);
    const next: EpisodeStoryboard = {
      ...effectiveStoryboard,
      projectAssetIds: nextIds,
      shots: [],
      updatedAt: new Date().toISOString(),
    };
    void onSaveStoryboard(next).catch((err) => {
      setError(err instanceof Error ? err.message : "保存本集素材失败");
    });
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

  const handleCopyMissingAssetsPrompt = () => {
    const missing = episodeGemini.projectAssetRefs
      .filter((r) => !r.image?.assetUrl)
      .map((r) => r.projectAsset);
    const targets =
      missing.length > 0
        ? missing
        : episodeGemini.projectAssetRefs.map((r) => r.projectAsset);
    if (targets.length === 0) return;
    const text = buildGeminiProjectAssetsBatchPrompt(
      targets,
      styleContext,
      story,
      targetAspect
    );
    if (!text) return;
    void copyText("__assets_prompt__", text);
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

  const collectUniqueRefSlots = (
    slots: readonly StoryboardGeminiImageSlot[]
  ) => {
    const uniqueSlots: StoryboardGeminiImageSlot[] = [];
    const seenAssetIds = new Set<string>();
    for (const slot of slots) {
      if (!slot.image.assetUrl || seenAssetIds.has(slot.image.assetId)) {
        continue;
      }
      seenAssetIds.add(slot.image.assetId);
      uniqueSlots.push(slot);
    }
    const captionText = uniqueSlots
      .map((slot, idx) =>
        slot.role === "project_asset"
          ? `图${idx + 1}：${slot.projectAssetName}（${slot.roleLabel}）`
          : `图${idx + 1}：${slot.characterName} ${slot.roleLabel}`
      )
      .join("\n");
    return { uniqueSlots, captionText };
  };

  const handleCopyCharacterFiles = async (
    slots: readonly StoryboardGeminiImageSlot[] = episodeGemini.allImageSlots,
    key = "__files__"
  ) => {
    const { uniqueSlots, captionText } = collectUniqueRefSlots(slots);
    if (uniqueSlots.length === 0) {
      toast.add({
        type: "warning",
        title: "暂无可复制的参考图",
        description: "请先为角色或场景/道具上传设定图",
      });
      return;
    }
    setError(null);
    setBusyCopyKey(key);
    try {
      const res = await api.assets.copyFilesToClipboard(
        uniqueSlots.map((slot) => slot.image.assetId),
        captionText
      );
      if (!res.ok) {
        toast.add({
          type: "warning",
          title: "暂不支持一次复制多张图片",
          description:
            res.error ?? "请改用「一键复制人物参考合图」或单张复制",
        });
        return;
      }
      markCopied(key);
      toast.add({
        type: "success",
        title: `已复制 ${res.count} 张原图到剪贴板`,
        description: captionText,
      });
    } catch (err) {
      toast.add({
        type: "error",
        title: "复制多张原图失败",
        description: getApiErrorMessage(
          err,
          "请改用「一键复制人物参考合图」"
        ),
      });
    } finally {
      setBusyCopyKey(null);
    }
  };

  const handleCopyRefImageCaptions = async () => {
    const { uniqueSlots, captionText } = collectUniqueRefSlots(
      episodeGemini.allImageSlots
    );
    if (uniqueSlots.length === 0) {
      toast.add({
        type: "warning",
        title: "暂无可复制的图注",
        description: "请先为角色或场景/道具上传设定图",
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(captionText);
      markCopied("__captions__");
      toast.add({
        type: "success",
        title: `已复制 ${uniqueSlots.length} 条图注到剪贴板`,
        description: captionText,
      });
    } catch (err) {
      toast.add({
        type: "error",
        title: "复制图注失败",
        description: getApiErrorMessage(err, "请检查浏览器剪贴板权限"),
      });
    }
  };

  const handleCopyPreviewImage = async (imageUrl: string) => {
    setError(null);
    setBusyCopyKey("__preview__");
    try {
      await copySingleImageToClipboard(imageUrl);
      markCopied("__preview__");
    } catch (err) {
      toast.add({
        type: "error",
        title: "复制图片失败",
        description: getApiErrorMessage(err, "请检查浏览器剪贴板权限"),
      });
    } finally {
      setBusyCopyKey(null);
    }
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
    framePosition?: number
  ) => {
    const slotKey = `${shotId}::${frameRole}`;
    setError(null);
    setUploadingShotId(slotKey);
    try {
      await onUploadShotImage(shotId, file, frameRole, framePosition);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传关键帧图失败");
    } finally {
      setUploadingShotId(null);
    }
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

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/15">
      <header className="@container flex h-14 shrink-0 items-center gap-3 border-b bg-card px-4 text-[13px]">
        <SidebarExpandButton />
        <button
          type="button"
          onClick={onInspectEpisode}
          title={`${project.name} / ${episode.name} · 分集设置`}
          className="flex min-w-0 flex-1 items-center gap-2 hover:text-primary"
        >
          <span className="hidden max-w-[55%] truncate text-muted-foreground @[520px]:block">
            {project.name}
          </span>
          <ChevronRight className="hidden size-3.5 shrink-0 text-muted-foreground @[520px]:block" />
          <span className="truncate font-semibold">{episode.name}</span>
          <Settings2 className="size-3.5 shrink-0 text-muted-foreground" />
        </button>

        {shots.length > 0 && (
          <div className="hidden items-center gap-2 text-[11px] text-muted-foreground lg:flex">
            <span>共 {shots.length} 镜</span>
            <span>·</span>
            <span>约 {plannedTotalSec} 秒</span>
            {ref2vaCount > 0 && (
              <>
                <span>·</span>
                <span>
                  {i2vShots.length} i2v / {ref2vaCount} ref2va
                </span>
              </>
            )}
            {i2vShots.length > 0 && (
              <>
                <span>·</span>
                <span>
                  关键帧 {uploadedCount}/{totalKeyframeCount}
                </span>
              </>
            )}
          </div>
        )}

        <div className="flex shrink-0 items-center gap-2">
          <div
            role="tablist"
            aria-label="视图切换"
            className="inline-flex items-center rounded-lg border bg-muted/50 p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={onBackToCanvas}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-muted-foreground transition hover:text-foreground"
            >
              <LayoutGrid className="size-3.5" />
              画布
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="inline-flex items-center gap-1 rounded-md bg-background px-2.5 py-1 font-medium text-foreground shadow-xs"
            >
              <ListOrdered className="size-3.5 text-primary" />
              分镜
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={onOpenPolish}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-muted-foreground transition hover:text-foreground"
            >
              <Clapperboard className="size-3.5" />
              审片
            </button>
          </div>
          <Button
            variant="outline"
            size="sm"
            title="合成成片"
            onClick={onOpenStitch}
          >
            <Film className="text-emerald-600" />
            <span className="hidden @[480px]:inline">合成成片</span>
          </Button>
          <BatchEnqueueButton
            shots={episode.shots}
            generationsByShotId={generationsByShotId}
            disabled={shots.length === 0}
            onEnqueue={onEnqueueEpisode}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-background/80 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {shots.length > 0 && (
                <div
                  role="group"
                  aria-label="复制参考图与图注"
                  className="inline-flex items-center divide-x divide-primary/15 overflow-hidden rounded-lg"
                >
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={
                      episodeGemini.allImageSlots.length === 0 ||
                      busyCopyKey !== null
                    }
                    className="h-8 gap-1.5 rounded-none text-xs"
                    onClick={() =>
                      void handleCopyCharacterFiles(
                        episodeGemini.allImageSlots,
                        "__files__"
                      )
                    }
                  >
                    {busyCopyKey === "__files__" ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : copiedKey === "__files__" ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <ImageIcon className="size-3.5" />
                    )}
                    {copiedKey === "__files__"
                      ? "已复制参考图"
                      : (() => {
                          const charCount = episodeGemini.allSlots.length;
                          const assetCount =
                            episodeGemini.allProjectAssetSlots.length;
                          if (charCount > 0 && assetCount > 0) {
                            return `一键复制参考图（${charCount} 人物 + ${assetCount} 素材）`;
                          }
                          if (charCount > 0) {
                            return `一键复制参考图（${charCount} 人物）`;
                          }
                          if (assetCount > 0) {
                            return `一键复制参考图（${assetCount} 素材）`;
                          }
                          return "一键复制参考图（0）";
                        })()}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={episodeGemini.allImageSlots.length === 0}
                    title="复制「图1：xxx 定妆照 / 图x：xxx（场景）」文字图注"
                    className="h-8 gap-1 rounded-none px-2.5 text-xs"
                    onClick={() => void handleCopyRefImageCaptions()}
                  >
                    {copiedKey === "__captions__" ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <FileText className="size-3.5" />
                    )}
                    <span>{copiedKey === "__captions__" ? "已复制" : "图注"}</span>
                  </Button>
                </div>
              )}

              {episodeGemini.projectAssetRefs.length > 0 && (() => {
                const missingAssetCount = episodeGemini.projectAssetRefs.filter(
                  (r) => !r.image?.assetUrl
                ).length;
                return (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={handleCopyMissingAssetsPrompt}
                  >
                    {copiedKey === "__assets_prompt__" ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                    {copiedKey === "__assets_prompt__"
                      ? "已复制素材出图 Prompt"
                      : missingAssetCount > 0
                        ? `复制待补图素材 Prompt (${missingAssetCount})`
                        : `复制本集素材 Prompt (${episodeGemini.projectAssetRefs.length})`}
                  </Button>
                );
              })()}

              {shots.length > 0 && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={i2vShots.length === 0}
                    className="h-8 gap-1.5 text-xs"
                    onClick={handleCopyAllPrompt}
                  >
                    {copiedKey === "__all__" ? (
                      <>
                        <Check className="size-3.5 text-emerald-600" />
                        已复制完整分镜 Prompt
                      </>
                    ) : (
                      <>
                        <Copy className="size-3.5" />
                        {i2vShots.length === 0
                          ? "全为 ref2va（无需关键帧图）"
                          : totalKeyframeCount > i2vShots.length
                            ? `一键复制 ${i2vShots.length} 镜 ${totalKeyframeCount} 张关键帧 Prompt`
                            : ref2vaCount > 0
                              ? `一键复制 ${i2vShots.length} 镜首帧 Prompt（跳过 ref2va）`
                              : "一键复制完整 Prompt（发给 Gemini 逐镜生图）"}
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={i2vShots.length === 0}
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => setBackfillDialogOpen(true)}
                  >
                    {batchUploading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Images className="size-3.5" />
                    )}
                    {batchUploading
                      ? "批量上传中..."
                      : `批量回传关键帧（${uploadedCount}/${totalKeyframeCount}）`}
                  </Button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={extractingAssets || !textModelConfigured}
                className="h-8 gap-1.5 text-xs"
                onClick={() => void handleExtractProjectAssets()}
              >
                {extractingAssets ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                {extractingAssets ? "提取中..." : "AI 提取/补充素材"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => setAssetsDialogOpen(true)}
              >
                <Settings2 className="size-3.5" />
                管理项目素材库 ({allProjectAssets.length})
              </Button>

              {shots.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => void onAddShot()}
                >
                  <Plus className="size-3.5" />
                  新建镜头
                </Button>
              )}
            </div>
          </div>

          <div className="flex min-w-0 divide-x border-b">
            {shots.length > 0 && (
              <StoryboardCharacterBar
                refs={episodeGemini.refs}
                allSlots={episodeGemini.allSlots}
                charactersById={charactersById}
                projectCast={project.cast}
                characterStylingMap={characterStylingMap}
                collapsed={refsCollapsed}
                onToggleCollapsed={toggleRefsCollapsed}
                onPreviewImage={setPreviewImage}
                onSelectStyling={handleChangeCharacterStyling}
              />
            )}

            <StoryboardProjectAssetBar
              resolvedRefs={episodeGemini.projectAssetRefs}
              uploadingAssetId={uploadingAssetId}
              collapsed={refsCollapsed}
              onToggleCollapsed={toggleRefsCollapsed}
              onUploadAssetImage={(assetId, file) =>
                void handleUploadProjectAssetImage(assetId, file)
              }
              onPreviewImage={setPreviewImage}
            />
          </div>

          {error && shots.length > 0 && !formExpanded && (
            <div className="border-b bg-destructive/10 px-4 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1">
            <div className="@container p-3">
              {shots.length === 0 ? (
                <div className="mx-auto flex max-w-md flex-col items-center justify-center py-12 text-center">
                  <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <Sparkles className="size-6" />
                  </div>
                  <h3 className="text-sm font-semibold">
                    输入故事，一键生成全套分镜
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    1. 在下方填写故事概要与出场角色（总时长与分镜数可留空由 AI 决定），点击「AI 生成分镜方案」（或点击下方直接新建镜头）。
                    <br />
                    2. 点「一键复制人物参考合图」贴进 Gemini，再点「一键复制完整 Prompt」发送，让 Gemini 逐镜出图。
                    <br />
                    3. 批量上传或直接在对应分镜槽粘贴回传首帧图，所有改动与画布实时同步。
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-4 gap-1.5 text-xs"
                    onClick={() => void onAddShot()}
                  >
                    <Plus className="size-3.5" />
                    手动新建镜头
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 @[920px]:grid-cols-2 @[1480px]:grid-cols-3">
                  {shots.map((shot, idx) => {
                    const shotRefs = resolveStoryboardCharacterRefs(
                      shot.characterIds,
                      charactersById,
                      storyboard?.characterImageMap,
                      {
                        projectCast: project.cast,
                        characterStylingMap,
                      }
                    );
                    const shotCharSlots = shotRefs.flatMap((r) => r.slots);
                    const shotAssetRefs = resolveStoryboardProjectAssetRefs(
                      shot.projectAssetIds ?? [],
                      projectAssetsById,
                      storyboard?.projectAssetImageMap,
                      shotCharSlots.length + 1
                    );
                    const shotAssetSlots = shotAssetRefs
                      .map((r) => r.slot)
                      .filter((s): s is NonNullable<typeof s> => s !== null);
                    const shotSlots: StoryboardGeminiImageSlot[] = [
                      ...shotCharSlots,
                      ...shotAssetSlots,
                    ];
                    const shotImgKey = `shot_img_${shot.id}`;
                    const hasCharImages = shotSlots.length > 0;

                    return (
                      <StoryboardShotCard
                        key={shot.id}
                        shot={shot}
                        fps={resolved.fps}
                        targetAspect={targetAspect}
                        allCharacters={characters}
                        charactersById={charactersById}
                        allProjectAssets={allProjectAssets}
                        projectAssetsById={projectAssetsById}
                        uploadingFrameKey={uploadingShotId}
                        copiedKey={copiedKey}
                        copiedImages={copiedKey === shotImgKey}
                        copyingImages={busyCopyKey === shotImgKey}
                        hasCharacterImages={hasCharImages}
                        canMoveUp={idx > 0}
                        canMoveDown={idx < shots.length - 1}
                        textModelConfigured={textModelConfigured}
                        onRefine={async (target, instruction) => {
                          const currentKeyframes = resolveShotKeyframes(shot);
                          const res = await api.episodes.refineStoryboardShot(
                            episode.id,
                            {
                              shotId: shot.syncedShotId ?? shot.id,
                              title: shot.title,
                              durationSec: shot.durationSec,
                              mode: shot.mode ?? "i2v",
                              characterIds: shot.characterIds,
                              imagePrompt: shot.imagePrompt,
                              keyframePrompts: currentKeyframes.map((kf) => ({
                                role: kf.role,
                                ...(kf.role === "middle"
                                  ? { position: kf.position }
                                  : {}),
                                prompt: kf.prompt,
                              })),
                              videoPrompt: shot.videoPrompt,
                              subtitle: shot.subtitle ?? "",
                              target,
                              instruction,
                              keyframeStrategy,
                            }
                          );
                          await handleUpdateShotPlan(shot.id, {
                            ...(res.refined.imagePrompt !== undefined
                              ? { imagePrompt: res.refined.imagePrompt }
                              : {}),
                            ...(res.refined.keyframePrompts !== undefined
                              ? {
                                  keyframes: res.refined.keyframePrompts.map(
                                    (kp) => {
                                      const existing = currentKeyframes.find(
                                        (k) => k.role === kp.role
                                      );
                                      return {
                                        ...kp,
                                        assetId: existing?.assetId ?? null,
                                        assetUrl: existing?.assetUrl ?? null,
                                        edgeId: existing?.edgeId ?? null,
                                      };
                                    }
                                  ),
                                }
                              : {}),
                            ...(res.refined.videoPrompt !== undefined
                              ? { videoPrompt: res.refined.videoPrompt }
                              : {}),
                            ...(res.refined.subtitle !== undefined
                              ? { subtitle: res.refined.subtitle }
                              : {}),
                          });
                        }}
                        onUpdate={(patch) =>
                          handleUpdateShotPlan(shot.id, patch)
                        }
                        onMoveUp={() => void onMoveShot(shot.id, "up")}
                        onMoveDown={() => void onMoveShot(shot.id, "down")}
                        onDelete={() => void handleDeleteShot(shot)}
                        onCopyPrompt={(frameRole) =>
                          void copyText(
                            frameRole ? `${shot.id}::${frameRole}` : shot.id,
                            buildGeminiShotCopy(
                              shot,
                              charactersById,
                              styleContext,
                              story,
                              storyboard?.characterImageMap,
                              {
                                projectCast: project.cast,
                                characterStylingMap,
                                projectAssetsById,
                                projectAssetImageMap:
                                  storyboard?.projectAssetImageMap,
                                aspectRatio: targetAspect,
                                ...(frameRole ? { frameRole } : {}),
                              }
                            )
                          )
                        }
                        onCopyImages={() =>
                          void handleCopyCharacterFiles(shotSlots, shotImgKey)
                        }
                        onUploadImage={(file, frameRole, framePosition) =>
                          handleSingleUpload(
                            shot.id,
                            file,
                            frameRole,
                            framePosition
                          )
                        }
                        onClearImage={(frameRole) =>
                          void onClearShotImage(shot.id, frameRole).catch(
                            (err) => {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : "清除关键帧图失败"
                              );
                            }
                          )
                        }
                        onPreviewImage={setPreviewImage}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </ScrollArea>
        </section>

        <StoryboardFormSidebar
          project={project}
          characters={characters}
          textModelConfigured={textModelConfigured}
          story={story}
          durationStr={durationStr}
          shotCountStr={shotCountStr}
          modeStrategy={modeStrategy}
          keyframeStrategy={keyframeStrategy}
          styleHint={styleHint}
          selectedCharIds={selectedCharIds}
          characterStylingMap={characterStylingMap}
          hasShots={shots.length > 0}
          expanded={formExpanded}
          generating={generating}
          error={error}
          onToggleExpanded={() => setFormExpanded((v) => !v)}
          onStoryChange={setStory}
          onDurationChange={setDurationStr}
          onShotCountChange={setShotCountStr}
          onModeStrategyChange={setModeStrategy}
          onKeyframeStrategyChange={setKeyframeStrategy}
          onStyleHintChange={setStyleHint}
          onToggleCharacter={toggleCharacter}
          onChangeCharacterStyling={handleChangeCharacterStyling}
          onClearCharacters={() => setSelectedCharIds([])}
          onOpenAddCharacter={() => setCharPickerOpen(true)}
          onPreviewImage={setPreviewImage}
          onGenerate={() => void handleGenerate()}
        />
      </div>

      <StoryboardBackfillDialog
        open={backfillDialogOpen}
        onOpenChange={setBackfillDialogOpen}
        shots={i2vShots}
        targetAspect={targetAspect}
        batchUploading={batchUploading}
        onUploadShotImage={handleSingleUpload}
        onClearShotImage={(shotId, frameRole) =>
          void onClearShotImage(shotId, frameRole).catch((err) => {
            setError(err instanceof Error ? err.message : "清除关键帧图失败");
          })
        }
        onBatchUploadImages={handleBatchUploadFiles}
      />

      <StoryboardImagePreviewDialog
        image={previewImage}
        copying={busyCopyKey === "__preview__"}
        copied={copiedKey === "__preview__"}
        onClose={() => setPreviewImage(null)}
        onCopy={(url) => void handleCopyPreviewImage(url)}
      />

      <ProjectAssetsDialog
        open={assetsDialogOpen}
        onOpenChange={setAssetsDialogOpen}
        project={project}
      />

      <ProjectCharacterPickerDialog
        open={charPickerOpen}
        onOpenChange={setCharPickerOpen}
        projectName={project.name}
        allCharacters={characters}
        existingCharacterIds={(project.cast ?? []).map((m) => m.characterId)}
        onAddExisting={async (ids) => {
          await onAddProjectCharacters(project.id, ids);
          setSelectedCharIds((prev) => [...new Set([...prev, ...ids])]);
        }}
        onCreateNew={async (data) => {
          const created = await onCreateCharacter({
            ...data,
            projectId: project.id,
          });
          setSelectedCharIds((prev) =>
            prev.includes(created.id) ? prev : [...prev, created.id]
          );
          return created;
        }}
      />

      {confirmDialog}
    </div>
  );
}
