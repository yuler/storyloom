import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildGeminiShotCopy,
  buildGeminiStoryboardCopyAll,
  collectStoryboardCharacterIds,
  resolveDefaults,
  resolveStoryboardCharacterRefs,
  sortNamedItemsNaturally,
  type Character,
  type EpisodeStoryboard,
  type Project,
  type StoryboardCharacterRef,
  type StoryboardModeStrategy,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import {
  ArrowLeft,
  Check,
  Copy,
  Images,
  Layers,
  Loader2,
  Play,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { api, type EpisodeDetail } from "@/lib/api";
import {
  copyCharacterSheetToClipboard,
  copySingleImageToClipboard,
  refsToSheetEntries,
} from "@/lib/characterSheet";
import { StoryboardCharacterBar } from "./StoryboardCharacterBar";
import { StoryboardFormSidebar } from "./StoryboardFormSidebar";
import { StoryboardShotCard } from "./StoryboardShotCard";
import { StoryboardSyncDialog } from "./StoryboardSyncDialog";

interface StoryboardPlannerProps {
  project: Project;
  episode: EpisodeDetail;
  characters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  canvasCharacterIds: string[];
  existingCanvasShotCount: number;
  deepseekConfigured: boolean;
  onBackToCanvas: () => void;
  onGenerateStoryboard: (data: {
    story: string;
    durationSec: number;
    shotCount?: number | null;
    modeStrategy: StoryboardModeStrategy;
    characterIds: string[];
    styleHint: string;
  }) => Promise<EpisodeStoryboard>;
  onSaveStoryboard: (storyboard: EpisodeStoryboard) => Promise<EpisodeStoryboard>;
  onUploadShotImage: (planShotId: string, file: File) => Promise<void>;
  onBatchUploadImages: (files: File[]) => Promise<void>;
  onSyncToCanvas: (mode: "replace" | "append") => Promise<void>;
  onEnqueueEpisode: () => void;
}

export function StoryboardPlanner({
  project,
  episode,
  characters,
  charactersById,
  canvasCharacterIds,
  existingCanvasShotCount,
  deepseekConfigured,
  onBackToCanvas,
  onGenerateStoryboard,
  onSaveStoryboard,
  onUploadShotImage,
  onBatchUploadImages,
  onSyncToCanvas,
  onEnqueueEpisode,
}: StoryboardPlannerProps) {
  const storyboard = episode.storyboard ?? null;
  const resolved = resolveDefaults(project, episode);
  const batchInputRef = useRef<HTMLInputElement>(null);

  const [story, setStory] = useState(storyboard?.story ?? "");
  const [durationStr, setDurationStr] = useState(
    String(storyboard?.durationSec ?? 30)
  );
  const [shotCountStr, setShotCountStr] = useState(
    storyboard?.shotCount != null ? String(storyboard.shotCount) : ""
  );
  const [modeStrategy, setModeStrategy] = useState<StoryboardModeStrategy>(
    storyboard?.modeStrategy ?? "auto"
  );
  const [styleHint, setStyleHint] = useState(storyboard?.styleHint ?? "");
  const [selectedCharIds, setSelectedCharIds] = useState<string[]>(
    storyboard?.characterIds ?? canvasCharacterIds
  );

  const [generating, setGenerating] = useState(false);
  const [batchUploading, setBatchUploading] = useState(false);
  const [uploadingShotId, setUploadingShotId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyCopyKey, setBusyCopyKey] = useState<string | null>(null);

  useEffect(() => {
    setStory(storyboard?.story ?? "");
    setDurationStr(String(storyboard?.durationSec ?? 30));
    setShotCountStr(
      storyboard?.shotCount != null ? String(storyboard.shotCount) : ""
    );
    setModeStrategy(storyboard?.modeStrategy ?? "auto");
    setStyleHint(storyboard?.styleHint ?? "");
    setSelectedCharIds(
      storyboard ? storyboard.characterIds : canvasCharacterIds
    );
    setError(null);
  }, [episode.id, storyboard?.updatedAt]);

  const styleContext = useMemo(
    () =>
      [project.stylePrefix.trim(), styleHint.trim(), project.styleSuffix.trim()]
        .filter(Boolean)
        .join("，"),
    [project.stylePrefix, project.styleSuffix, styleHint]
  );

  const shots = storyboard?.shots ?? [];
  const i2vShots = shots.filter((s) => (s.mode ?? "i2v") !== "ref2va");
  const ref2vaCount = shots.length - i2vShots.length;
  const uploadedCount = i2vShots.filter((s) => Boolean(s.imageAssetUrl)).length;
  const plannedTotalSec =
    Math.round(shots.reduce((sum, s) => sum + s.durationSec, 0) * 10) / 10;

  const episodeCharRefs = useMemo(() => {
    const ids = storyboard
      ? collectStoryboardCharacterIds(storyboard)
      : selectedCharIds;
    return resolveStoryboardCharacterRefs(
      ids,
      charactersById,
      storyboard?.characterImageMap
    );
  }, [storyboard, selectedCharIds, charactersById]);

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
    const durationSec = Number.parseFloat(durationStr);
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      setError("请输入有效的目标总时长（秒）");
      return;
    }
    const parsedCount = shotCountStr.trim()
      ? Number.parseInt(shotCountStr.trim(), 10)
      : null;
    if (
      parsedCount !== null &&
      (!Number.isFinite(parsedCount) || parsedCount <= 0)
    ) {
      setError("分镜数需为正整数，或留空自动拆分");
      return;
    }

    if (shots.length > 0) {
      const ok = await confirm({
        title: "覆盖已有分镜草稿",
        description: `当前分集已有 ${shots.length} 个分镜草稿，重新生成将覆盖现有分镜内容（含已绑定的首帧图引用）。确定继续吗？`,
        confirmLabel: "确认覆盖",
      });
      if (!ok) return;
    }

    setError(null);
    setGenerating(true);
    try {
      await onGenerateStoryboard({
        story: story.trim(),
        durationSec,
        shotCount: parsedCount,
        modeStrategy,
        characterIds: selectedCharIds,
        styleHint: styleHint.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "DeepSeek 分镜生成失败");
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
      setError("复制失败，请检查浏览器剪贴板权限");
    }
  };

  const handleCopyAllPrompt = () => {
    if (!storyboard || i2vShots.length === 0) return;
    const text = buildGeminiStoryboardCopyAll(
      storyboard,
      charactersById,
      styleContext
    );
    if (!text) return;
    void copyText("__all__", text);
  };

  const handleCopyCharacterSheet = async (
    refs: readonly StoryboardCharacterRef[],
    key: string
  ) => {
    const entries = refsToSheetEntries(refs);
    if (entries.length === 0) {
      setError("当前出场角色还没有可用的设定图，请先在角色库上传");
      return;
    }
    setError(null);
    setBusyCopyKey(key);
    try {
      await copyCharacterSheetToClipboard(entries);
      markCopied(key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "复制人物参考合图失败");
    } finally {
      setBusyCopyKey(null);
    }
  };

  const handleCopyCharacterFiles = async (
    refs: readonly StoryboardCharacterRef[] = episodeCharRefs,
    key = "__files__"
  ) => {
    const entries = refsToSheetEntries(refs);
    if (entries.length === 0) {
      setError("当前出场角色还没有可用的设定图，请先在角色库上传");
      return;
    }
    setError(null);
    setBusyCopyKey(key);
    try {
      await api.assets.copyFilesToClipboard(
        Array.from(new Set(entries.map((e) => e.assetId)))
      );
      markCopied(key);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "复制多张原图失败，请改用「一键复制人物参考合图」"
      );
    } finally {
      setBusyCopyKey(null);
    }
  };

  const handleCopySingleCharacter = async (
    characterId: string,
    imageUrl: string
  ) => {
    const key = `char_${characterId}`;
    setError(null);
    setBusyCopyKey(key);
    try {
      await copySingleImageToClipboard(imageUrl);
      markCopied(key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "复制角色图片失败");
    } finally {
      setBusyCopyKey(null);
    }
  };

  const handleSelectCharacterImage = (characterId: string, imageId: string) => {
    if (!storyboard) return;
    const next: EpisodeStoryboard = {
      ...storyboard,
      characterImageMap: {
        ...(storyboard.characterImageMap ?? {}),
        [characterId]: imageId,
      },
      updatedAt: new Date().toISOString(),
    };
    void onSaveStoryboard(next).catch((err) => {
      setError(err instanceof Error ? err.message : "保存角色选图失败");
    });
  };

  const handleUpdateShotPlan = (
    planShotId: string,
    patch: Partial<StoryboardShotPlan>
  ) => {
    if (!storyboard) return;
    const next: EpisodeStoryboard = {
      ...storyboard,
      shots: storyboard.shots.map((s) =>
        s.id === planShotId ? { ...s, ...patch } : s
      ),
      updatedAt: new Date().toISOString(),
    };
    void onSaveStoryboard(next).catch((err) => {
      setError(err instanceof Error ? err.message : "保存分镜失败");
    });
  };

  const handleSingleUpload = async (planShotId: string, file: File) => {
    setError(null);
    setUploadingShotId(planShotId);
    try {
      await onUploadShotImage(planShotId, file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传首帧图失败");
    } finally {
      setUploadingShotId(null);
    }
  };

  const handleBatchFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (fileList.length === 0) return;

    const sorted = sortNamedItemsNaturally(fileList);
    setError(null);
    setBatchUploading(true);
    try {
      await onBatchUploadImages(sorted);
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量上传首帧图失败");
    } finally {
      setBatchUploading(false);
    }
  };

  const handleRequestSync = () => {
    if (shots.length === 0) return;
    if (existingCanvasShotCount > 0) {
      setSyncDialogOpen(true);
    } else {
      void executeSync("replace");
    }
  };

  const executeSync = async (mode: "replace" | "append") => {
    setSyncDialogOpen(false);
    setError(null);
    setSyncing(true);
    try {
      await onSyncToCanvas(mode);
      onBackToCanvas();
    } catch (err) {
      setError(err instanceof Error ? err.message : "同步到画布失败");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/15">
      <div className="flex h-11 shrink-0 items-center justify-between border-b bg-background px-3">
        <div className="flex items-center gap-2 text-xs">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            onClick={onBackToCanvas}
          >
            <ArrowLeft className="size-3.5" />
            返回画布
          </Button>
          <Separator orientation="vertical" className="h-4" />
          <span className="text-muted-foreground">{project.name}</span>
          <span className="text-muted-foreground">/</span>
          <span className="font-semibold">{episode.name}</span>
          <Badge variant="secondary" className="gap-1 text-[10px]">
            <Sparkles className="size-2.5" />
            AI 分镜策划
          </Badge>
        </div>

        {shots.length > 0 && (
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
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
                  已回传首帧图 {uploadedCount}/{i2vShots.length}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <StoryboardFormSidebar
          project={project}
          characters={characters}
          deepseekConfigured={deepseekConfigured}
          story={story}
          durationStr={durationStr}
          shotCountStr={shotCountStr}
          modeStrategy={modeStrategy}
          styleHint={styleHint}
          selectedCharIds={selectedCharIds}
          hasShots={shots.length > 0}
          generating={generating}
          error={error}
          onStoryChange={setStory}
          onDurationChange={setDurationStr}
          onShotCountChange={setShotCountStr}
          onModeStrategyChange={setModeStrategy}
          onStyleHintChange={setStyleHint}
          onToggleCharacter={toggleCharacter}
          onClearCharacters={() => setSelectedCharIds([])}
          onGenerate={() => void handleGenerate()}
        />

        <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {shots.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-background/80 px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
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
                          ? "全为 ref2va（无需首帧图）"
                          : ref2vaCount > 0
                            ? `一键复制 ${i2vShots.length} 镜首帧 Prompt（跳过 ref2va）`
                            : "一键复制完整 Prompt（发给 Gemini 逐镜生图）"}
                      </>
                    )}
                  </Button>

                  <input
                    ref={batchInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => void handleBatchFileChange(e)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={batchUploading || i2vShots.length === 0}
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => batchInputRef.current?.click()}
                  >
                    {batchUploading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Images className="size-3.5" />
                    )}
                    {batchUploading ? "批量上传中..." : "批量回传首帧图"}
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={syncing}
                    className="h-8 gap-1.5 text-xs"
                    onClick={handleRequestSync}
                  >
                    {syncing ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Layers className="size-3.5" />
                    )}
                    {syncing ? "同步中..." : "同步到画布"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={existingCanvasShotCount === 0}
                    title={
                      existingCanvasShotCount === 0
                        ? "先同步到画布"
                        : "把画布上全部分镜加入渲染队列"
                    }
                    className="h-8 gap-1.5 text-xs"
                    onClick={onEnqueueEpisode}
                  >
                    <Play className="size-3.5 fill-current" />
                    批量生成（{existingCanvasShotCount} 镜）
                  </Button>
                </div>
              </div>

              <StoryboardCharacterBar
                refs={episodeCharRefs}
                charactersById={charactersById}
                copiedKey={copiedKey}
                busyKey={busyCopyKey}
                onCopySheet={() =>
                  void handleCopyCharacterSheet(episodeCharRefs, "__sheet__")
                }
                onCopyFiles={() => void handleCopyCharacterFiles()}
                onCopySingle={(charId, url) =>
                  void handleCopySingleCharacter(charId, url)
                }
                onSelectImage={handleSelectCharacterImage}
              />
            </>
          )}

          {error && shots.length > 0 && (
            <div className="border-b bg-destructive/10 px-4 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1">
            <div className="p-4">
              {shots.length === 0 ? (
                <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
                  <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <Sparkles className="size-6" />
                  </div>
                  <h3 className="text-sm font-semibold">
                    输入故事与时长，一键生成全套分镜
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    1. 左侧填写故事概要、总时长与出场角色，点击「DeepSeek 生成分镜方案」。
                    <br />
                    2. 点「一键复制人物参考合图」贴进 Gemini，再点「一键复制完整 Prompt」发送，让 Gemini 逐镜出图。
                    <br />
                    3. 批量上传或直接在对应分镜槽粘贴回传首帧图，最后点「同步到画布」。
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {shots.map((shot) => {
                    const shotRefs = resolveStoryboardCharacterRefs(
                      shot.characterIds,
                      charactersById,
                      storyboard?.characterImageMap
                    );
                    const shotImgKey = `shot_img_${shot.id}`;
                    const hasCharImages = shotRefs.some(
                      (r) => r.imageIndex !== null
                    );

                    return (
                      <StoryboardShotCard
                        key={shot.id}
                        shot={shot}
                        fps={resolved.fps}
                        allCharacters={characters}
                        charactersById={charactersById}
                        uploading={uploadingShotId === shot.id}
                        copiedPrompt={copiedKey === shot.id}
                        copiedImages={copiedKey === shotImgKey}
                        copyingImages={busyCopyKey === shotImgKey}
                        hasCharacterImages={hasCharImages}
                        onUpdate={(patch) =>
                          handleUpdateShotPlan(shot.id, patch)
                        }
                        onCopyPrompt={() =>
                          void copyText(
                            shot.id,
                            buildGeminiShotCopy(
                              shot,
                              charactersById,
                              styleContext,
                              storyboard?.story,
                              storyboard?.characterImageMap
                            )
                          )
                        }
                        onCopyImages={() =>
                          void handleCopyCharacterFiles(shotRefs, shotImgKey)
                        }
                        onUploadImage={(file) =>
                          handleSingleUpload(shot.id, file)
                        }
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </ScrollArea>
        </section>
      </div>

      <StoryboardSyncDialog
        open={syncDialogOpen}
        existingCanvasShotCount={existingCanvasShotCount}
        onOpenChange={setSyncDialogOpen}
        onConfirm={(mode) => void executeSync(mode)}
      />
      {confirmDialog}
    </div>
  );
}
