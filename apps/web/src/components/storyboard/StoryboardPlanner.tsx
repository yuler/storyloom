import { useMemo, useState } from "react";
import {
  resolveDefaults,
  type Character,
  type CharacterStyling,
  type EnqueueFilter,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type GenerationView,
  type Project,
  type StoryboardKeyframeStrategy,
  type StoryboardLongTakeStrategy,
  type StoryboardModeStrategy,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { ChevronRight, Film, Settings2 } from "lucide-react";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { BatchEnqueueButton } from "@/components/shared/BatchEnqueueButton";
import {
  countPolishAttention,
  EpisodeViewTabs,
} from "@/components/shared/EpisodeViewTabs";
import {
  EpisodeHeaderStats,
  type EpisodeHeaderStatsValue,
} from "@/components/shared/EpisodeHeaderStats";
import { EpisodeStoryButton } from "@/components/shared/EpisodeStoryDialog";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useRegisterCommandContext } from "@/hooks/useCommandPaletteStore";
import { useHotkeys } from "@/hooks/useHotkeys";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import type { EpisodeDetail } from "@/lib/api";
import { withShortcutTitle } from "@/lib/shortcuts";
import { ProjectAssetsDialog } from "@/components/ProjectAssetsDialog";
import { ProjectCharacterPickerDialog } from "@/components/ProjectCharacterPickerDialog";
import { StoryboardBackfillDialog } from "./StoryboardBackfillDialog";
import {
  StoryboardCharacterBar,
  type StoryboardPreviewImage,
} from "./StoryboardCharacterBar";
import { StoryboardFormSidebar } from "./StoryboardFormSidebar";
import {
  buildStoryboardPreviewGallery,
  StoryboardImagePreviewDialog,
  type StoryboardPreviewSource,
} from "./StoryboardImagePreviewDialog";
import { StoryboardPlannerToolbar } from "./StoryboardPlannerToolbar";
import { StoryboardProjectAssetBar } from "./StoryboardProjectAssetBar";
import { StoryboardShotGrid } from "./StoryboardShotGrid";
import { useStoryboardClipboard } from "./useStoryboardClipboard";
import { useStoryboardPlannerState } from "./useStoryboardPlannerState";

interface StoryboardPlannerProps {
  project: Project;
  episode: EpisodeDetail;
  headerStats?: EpisodeHeaderStatsValue | null;
  shotPlans: StoryboardShotPlan[];
  characters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  generationsByShotId: Map<string, GenerationView[]>;
  canvasCharacterIds: string[];
  textModelConfigured: boolean;
  onBackToCanvas: () => void;
  onOpenPolish: () => void;
  onInspectEpisode: () => void;
  onOpenStory: () => void;
  onOpenStitch: () => void;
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
  onAddShot: () => Promise<void>;
  onDeleteShot: (shotId: string) => Promise<void>;
  onMoveShot: (shotId: string, direction: "up" | "down") => Promise<void>;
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
  headerStats = null,
  shotPlans,
  characters,
  charactersById,
  generationsByShotId,
  canvasCharacterIds,
  textModelConfigured,
  onBackToCanvas,
  onOpenPolish,
  onInspectEpisode,
  onOpenStory,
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
  const resolved = resolveDefaults(project, episode);
  const targetAspect = { width: resolved.width, height: resolved.height };

  const [assetsDialogOpen, setAssetsDialogOpen] = useState(false);
  const [charPickerOpen, setCharPickerOpen] = useState(false);
  const [backfillDialogOpen, setBackfillDialogOpen] = useState(false);
  const [previewState, setPreviewState] = useState<{
    image: StoryboardPreviewImage;
    source: StoryboardPreviewSource;
  } | null>(null);
  const openPreview = (
    source: StoryboardPreviewSource,
    image: StoryboardPreviewImage
  ) => setPreviewState({ image, source });
  const [refsCollapsed, setRefsCollapsed] = usePersistedBool(
    "storyloom:storyboardRefsCollapsed",
    false
  );
  const [listLayout, setListLayout] = usePersistedBool(
    "storyloom:storyboardListLayout",
    false
  );
  const shotLayout = listLayout ? "list" : "grid";
  const toggleRefsCollapsed = () => setRefsCollapsed((v) => !v);
  const { confirm, confirmDialog } = useConfirm();

  const state = useStoryboardPlannerState({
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
  });

  const {
    copiedKey,
    busyCopyKey,
    copyText,
    handleCopyAllPrompt,
    handleCopyMissingAssetsPrompt,
    handleCopyCharacterFiles,
    handleCopyRefImageCaptions,
    handleCopyPreviewImage,
  } = useStoryboardClipboard({
    effectiveStoryboard: state.effectiveStoryboard,
    i2vShotsCount: state.i2vShots.length,
    charactersById,
    projectCast: project.cast,
    projectAssetsById: state.projectAssetsById,
    styleContext: state.styleContext,
    projectDescription: project.description,
    targetAspect,
    episodeGemini: state.episodeGemini,
    onClearError: () => state.setError(null),
  });

  useRegisterCommandContext("storyboard", () => ({
    listLayout,
    shotCount: state.shots.length,
    canCopyRefs:
      state.shots.length > 0 &&
      state.episodeGemini.allImageSlots.length > 0 &&
      busyCopyKey === null,
    canCopyPrompts: state.shots.length > 0 && state.i2vShots.length > 0,
    canBackfill: state.shots.length > 0 && state.i2vShots.length > 0,
    addShot: () => void onAddShot(),
    toggleLayout: () => setListLayout((v) => !v),
    copyRefs: () => void handleCopyCharacterFiles(),
    copyPrompts: () => void handleCopyAllPrompt("all"),
    openBackfill: () => setBackfillDialogOpen(true),
  }));

  useHotkeys(
    [
      {
        key: "n",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => void onAddShot(),
      },
      {
        key: "v",
        noModifiers: true,
        shift: false,
        enabled: state.shots.length > 0,
        preventDefault: true,
        handler: () => setListLayout((v) => !v),
      },
      {
        key: "c",
        noModifiers: true,
        shift: false,
        enabled:
          state.shots.length > 0 &&
          state.episodeGemini.allImageSlots.length > 0 &&
          busyCopyKey === null,
        preventDefault: true,
        handler: () => void handleCopyCharacterFiles(),
      },
      {
        key: "p",
        noModifiers: true,
        shift: false,
        enabled: state.shots.length > 0 && state.i2vShots.length > 0,
        preventDefault: true,
        handler: () => void handleCopyAllPrompt("all"),
      },
      {
        key: "u",
        noModifiers: true,
        shift: false,
        enabled: state.shots.length > 0 && state.i2vShots.length > 0,
        preventDefault: true,
        handler: () => setBackfillDialogOpen(true),
      },
      {
        key: "e",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => onOpenStitch(),
      },
    ],
    { scope: "global" }
  );

  const polishAttentionCount = useMemo(
    () => countPolishAttention(episode.shots, generationsByShotId),
    [episode.shots, generationsByShotId]
  );

  const previewGallery = useMemo(
    () =>
      previewState
        ? buildStoryboardPreviewGallery(previewState.source, {
            shots: state.shots,
            characterRefs: state.episodeGemini.refs,
            projectAssetRefs: state.episodeGemini.projectAssetRefs,
            selectedCharIds: state.selectedCharIds,
            characterStylingMap: state.characterStylingMap,
            charactersById,
            projectCast: project.cast,
          })
        : [],
    [
      previewState,
      state.shots,
      state.episodeGemini.refs,
      state.episodeGemini.projectAssetRefs,
      state.selectedCharIds,
      state.characterStylingMap,
      charactersById,
      project.cast,
    ]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/15">
      <header className="@container flex h-14 shrink-0 items-center gap-3 border-b bg-card px-4 text-[13px]">
        <SidebarExpandButton />
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={onInspectEpisode}
            title={`${project.name} / ${episode.name} · 分集设置`}
            className="flex min-w-0 shrink items-center gap-2 hover:text-primary"
          >
            <span className="hidden max-w-[260px] truncate text-muted-foreground @[520px]:block">
              {project.name}
            </span>
            <ChevronRight className="hidden size-3.5 shrink-0 text-muted-foreground @[520px]:block" />
            <span className="truncate font-semibold">{episode.name}</span>
            <Settings2 className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
          <EpisodeHeaderStats stats={headerStats} />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <EpisodeViewTabs
            active="storyboard"
            attentionCount={polishAttentionCount}
            onSelectCanvas={onBackToCanvas}
            onSelectReview={onOpenPolish}
          />
          <EpisodeStoryButton
            hasStory={Boolean(state.story.trim())}
            onClick={onOpenStory}
          />
          <Button
            variant="outline"
            size="sm"
            title={withShortcutTitle("合成成片", "E")}
            onClick={onOpenStitch}
          >
            <Film className="text-emerald-600" />
            <span className="hidden @[480px]:inline">合成成片</span>
            <ShortcutKbd keys="E" className="hidden @[640px]:inline-flex" />
          </Button>
          <BatchEnqueueButton
            shots={episode.shots}
            generationsByShotId={generationsByShotId}
            disabled={state.shots.length === 0}
            hotkey="B"
            onEnqueue={onEnqueueEpisode}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <StoryboardPlannerToolbar
            shotsCount={state.shots.length}
            i2vShotsCount={state.i2vShots.length}
            ref2vaCount={state.ref2vaCount}
            uploadedCount={state.uploadedCount}
            totalKeyframeCount={state.totalKeyframeCount}
            allProjectAssetsCount={state.allProjectAssets.length}
            episodeGemini={state.episodeGemini}
            copiedKey={copiedKey}
            busyCopyKey={busyCopyKey}
            batchUploading={state.batchUploading}
            extractingAssets={state.extractingAssets}
            textModelConfigured={textModelConfigured}
            shotLayout={shotLayout}
            onShotLayoutChange={(next) => setListLayout(next === "list")}
            onCopyCharacterFiles={() =>
              void handleCopyCharacterFiles(
                state.episodeGemini.allImageSlots,
                "__files__"
              )
            }
            onCopyRefImageCaptions={() => void handleCopyRefImageCaptions()}
            onCopyMissingAssetsPrompt={handleCopyMissingAssetsPrompt}
            onCopyAllPrompt={handleCopyAllPrompt}
            onOpenBackfill={() => setBackfillDialogOpen(true)}
            onExtractProjectAssets={() =>
              void state.handleExtractProjectAssets()
            }
            onOpenAssetsDialog={() => setAssetsDialogOpen(true)}
            onAddShot={() => void onAddShot()}
          />

          <div className="flex min-w-0 divide-x border-b">
            {state.shots.length > 0 && (
              <StoryboardCharacterBar
                refs={state.episodeGemini.refs}
                allSlots={state.episodeGemini.allSlots}
                charactersById={charactersById}
                projectCast={project.cast}
                characterStylingMap={state.characterStylingMap}
                collapsed={refsCollapsed}
                onToggleCollapsed={toggleRefsCollapsed}
                onPreviewImage={(img) => openPreview("characters", img)}
                onSelectStyling={state.handleChangeCharacterStyling}
              />
            )}

            <StoryboardProjectAssetBar
              resolvedRefs={state.episodeGemini.projectAssetRefs}
              uploadingAssetId={state.uploadingAssetId}
              collapsed={refsCollapsed}
              onToggleCollapsed={toggleRefsCollapsed}
              onUploadAssetImage={(assetId, file) =>
                void state.handleUploadProjectAssetImage(assetId, file)
              }
              onPreviewImage={(img) => openPreview("assets", img)}
            />
          </div>

          {state.error && state.shots.length > 0 && !state.formExpanded && (
            <div className="border-b bg-destructive/10 px-4 py-2 text-xs text-destructive">
              {state.error}
            </div>
          )}

          <StoryboardShotGrid
            episodeId={episode.id}
            project={project}
            storyboard={state.storyboard}
            shots={state.shots}
            fps={resolved.fps}
            targetAspect={targetAspect}
            story={state.story}
            styleContext={state.styleContext}
            keyframeStrategy={state.keyframeStrategy}
            characterStylingMap={state.characterStylingMap}
            characters={characters}
            charactersById={charactersById}
            allProjectAssets={state.allProjectAssets}
            projectAssetsById={state.projectAssetsById}
            uploadingShotId={state.uploadingShotId}
            copiedKey={copiedKey}
            busyCopyKey={busyCopyKey}
            textModelConfigured={textModelConfigured}
            layout={shotLayout}
            onAddShot={onAddShot}
            onUpdateShotPlan={state.handleUpdateShotPlan}
            onMoveShot={onMoveShot}
            onDeleteShot={state.handleDeleteShot}
            onCopyText={copyText}
            onCopyCharacterFiles={handleCopyCharacterFiles}
            onUploadShotImage={state.handleSingleUpload}
            onClearShotImage={state.handleClearShotImage}
            onPreviewImage={(img) => openPreview("shots", img)}
          />
        </section>

        <StoryboardFormSidebar
          project={project}
          characters={characters}
          textModelConfigured={textModelConfigured}
          story={state.story}
          durationStr={state.durationStr}
          shotCountStr={state.shotCountStr}
          modeStrategy={state.modeStrategy}
          keyframeStrategy={state.keyframeStrategy}
          longTakeStrategy={state.longTakeStrategy}
          styleHint={state.styleHint}
          selectedCharIds={state.selectedCharIds}
          characterStylingMap={state.characterStylingMap}
          hasShots={state.shots.length > 0}
          expanded={state.formExpanded}
          generating={state.generating}
          error={state.error}
          onToggleExpanded={() => state.setFormExpanded((v) => !v)}
          onStoryChange={state.setStory}
          onStoryBlur={state.handleSaveStory}
          onDurationChange={state.setDurationStr}
          onShotCountChange={state.setShotCountStr}
          onModeStrategyChange={state.setModeStrategy}
          onKeyframeStrategyChange={state.setKeyframeStrategy}
          onLongTakeStrategyChange={state.setLongTakeStrategy}
          onStyleHintChange={state.setStyleHint}
          onToggleCharacter={state.toggleCharacter}
          onChangeCharacterStyling={state.handleChangeCharacterStyling}
          onClearCharacters={() => state.setSelectedCharIds([])}
          onOpenAddCharacter={() => setCharPickerOpen(true)}
          onPreviewImage={(img) => openPreview("formCharacters", img)}
          onGenerate={() => void state.handleGenerate()}
        />
      </div>

      <StoryboardBackfillDialog
        open={backfillDialogOpen}
        onOpenChange={setBackfillDialogOpen}
        shots={state.i2vShots}
        targetAspect={targetAspect}
        batchUploading={state.batchUploading}
        onUploadShotImage={state.handleSingleUpload}
        onClearShotImage={state.handleClearShotImage}
        onBatchUploadImages={state.handleBatchUploadFiles}
      />

      <StoryboardImagePreviewDialog
        image={previewState?.image ?? null}
        gallery={previewGallery}
        copying={
          previewState !== null &&
          busyCopyKey === `__preview__:${previewState.image.url}`
        }
        copied={
          previewState !== null &&
          copiedKey === `__preview__:${previewState.image.url}`
        }
        onClose={() => setPreviewState(null)}
        onSelectImage={(nextImage) =>
          setPreviewState((prev) =>
            prev ? { ...prev, image: nextImage } : null
          )
        }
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
          state.setSelectedCharIds((prev) => [...new Set([...prev, ...ids])]);
        }}
        onCreateNew={async (data) => {
          const created = await onCreateCharacter({
            ...data,
            projectId: project.id,
          });
          state.setSelectedCharIds((prev) =>
            prev.includes(created.id) ? prev : [...prev, created.id]
          );
          return created;
        }}
      />

      {confirmDialog}
    </div>
  );
}
