import {
  buildGeminiShotCopy,
  resolveShotKeyframes,
  resolveStoryboardCharacterRefs,
  resolveStoryboardProjectAssetRefs,
  type Character,
  type CharacterStyling,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type Project,
  type ProjectAsset,
  type StoryboardGeminiImageSlot,
  type StoryboardKeyframeStrategy,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { api } from "@/lib/api";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";
import { StoryboardShotCard } from "./StoryboardShotCard";

interface StoryboardShotGridProps {
  episodeId: string;
  project: Project;
  storyboard: EpisodeStoryboard | null;
  shots: StoryboardShotPlan[];
  fps: number;
  targetAspect: { width: number; height: number };
  story: string;
  styleContext: string;
  keyframeStrategy: StoryboardKeyframeStrategy;
  characterStylingMap: Record<string, CharacterStyling>;
  characters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  allProjectAssets: ProjectAsset[];
  projectAssetsById: ReadonlyMap<string, ProjectAsset>;
  uploadingShotId: string | null;
  copiedKey: string | null;
  busyCopyKey: string | null;
  textModelConfigured: boolean;
  layout?: "grid" | "list";
  onAddShot: () => Promise<void>;
  onUpdateShotPlan: (
    shotId: string,
    patch: Partial<StoryboardShotPlan>
  ) => void;
  onMoveShot: (shotId: string, direction: "up" | "down") => Promise<void>;
  onDeleteShot: (shot: StoryboardShotPlan) => Promise<void>;
  onCopyText: (key: string, text: string) => Promise<void>;
  onCopyCharacterFiles: (
    slots: readonly StoryboardGeminiImageSlot[],
    key: string
  ) => Promise<void>;
  onUploadShotImage: (
    shotId: string,
    file: File,
    frameRole: FrameAnchorRole,
    framePosition?: number,
    options?: { isPaste?: boolean }
  ) => Promise<void>;
  onClearShotImage: (shotId: string, frameRole: FrameAnchorRole) => void;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

export function StoryboardShotGrid({
  episodeId,
  project,
  storyboard,
  shots,
  fps,
  targetAspect,
  story,
  styleContext,
  keyframeStrategy,
  characterStylingMap,
  characters,
  charactersById,
  allProjectAssets,
  projectAssetsById,
  uploadingShotId,
  copiedKey,
  busyCopyKey,
  textModelConfigured,
  layout = "grid",
  onAddShot,
  onUpdateShotPlan,
  onMoveShot,
  onDeleteShot,
  onCopyText,
  onCopyCharacterFiles,
  onUploadShotImage,
  onClearShotImage,
  onPreviewImage,
}: StoryboardShotGridProps) {
  return (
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
              1. 在下方填写故事概要与出场角色（总时长与分镜数可留空由 AI
              决定），点击「AI 生成分镜方案」（或点击下方直接新建镜头）。
              <br />
              2. 点「一键复制参考图」贴进 Gemini，再点「一键复制完整
              Prompt」发送，让 Gemini 逐镜出图。
              <br />
              3.
              批量上传或直接在对应分镜槽粘贴回传首帧图，所有改动与画布实时同步。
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
          <div
            className={
              layout === "list"
                ? "flex flex-col gap-2.5"
                : "grid grid-cols-1 gap-2.5 @[920px]:grid-cols-2 @[1480px]:grid-cols-3"
            }
          >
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
                  fps={fps}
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
                  layout={layout}
                  onRefine={async (target, instruction) => {
                    const currentKeyframes = resolveShotKeyframes(shot);
                    const res = await api.episodes.refineStoryboardShot(
                      episodeId,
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
                    await onUpdateShotPlan(shot.id, {
                      ...(res.refined.imagePrompt !== undefined
                        ? { imagePrompt: res.refined.imagePrompt }
                        : {}),
                      ...(res.refined.keyframePrompts !== undefined
                        ? {
                            keyframes: res.refined.keyframePrompts.map((kp) => {
                              const existing = currentKeyframes.find(
                                (k) => k.role === kp.role
                              );
                              return {
                                ...kp,
                                assetId: existing?.assetId ?? null,
                                assetUrl: existing?.assetUrl ?? null,
                                edgeId: existing?.edgeId ?? null,
                              };
                            }),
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
                  onUpdate={(patch) => onUpdateShotPlan(shot.id, patch)}
                  onMoveUp={() => void onMoveShot(shot.id, "up")}
                  onMoveDown={() => void onMoveShot(shot.id, "down")}
                  onDelete={() => void onDeleteShot(shot)}
                  onCopyPrompt={(frameRole) =>
                    void onCopyText(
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
                    void onCopyCharacterFiles(shotSlots, shotImgKey)
                  }
                  onUploadImage={(file, frameRole, framePosition, options) =>
                    onUploadShotImage(
                      shot.id,
                      file,
                      frameRole,
                      framePosition,
                      options
                    )
                  }
                  onClearImage={(frameRole) =>
                    onClearShotImage(shot.id, frameRole)
                  }
                  onPreviewImage={onPreviewImage}
                />
              );
            })}
          </div>
        )}
      </div>
    </ScrollArea>
  );
}
