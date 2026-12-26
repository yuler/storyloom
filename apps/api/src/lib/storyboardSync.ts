import {
  durationSecToH3Frames,
  getFirstKeyframePrompt,
  normalizeShotKeyframePrompts,
  ShotKeyframePromptSchema,
  type ShotKeyframePrompt,
  type ShotMode,
  type ShotReviewStatus,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { z } from "zod";
import type { shots } from "../db/schema";

const KeyframePromptsArraySchema = z.array(ShotKeyframePromptSchema);

export function parseShotKeyframePrompts(
  row: Pick<typeof shots.$inferSelect, "imagePrompt" | "keyframePromptsJson" | "mode">
): ShotKeyframePrompt[] {
  let raw: ShotKeyframePrompt[] = [];
  if (row.keyframePromptsJson) {
    try {
      const parsed = KeyframePromptsArraySchema.safeParse(
        JSON.parse(row.keyframePromptsJson)
      );
      if (parsed.success) raw = parsed.data;
    } catch {
      raw = [];
    }
  }
  return normalizeShotKeyframePrompts({
    imagePrompt: row.imagePrompt,
    keyframePrompts: raw,
    mode: row.mode,
  });
}

export function parseShotProjectAssetIds(
  row: Pick<typeof shots.$inferSelect, "projectAssetIdsJson">
): string[] {
  if (!row.projectAssetIdsJson) return [];
  try {
    const parsed = z.array(z.string()).safeParse(JSON.parse(row.projectAssetIdsJson));
    return parsed.success ? Array.from(new Set(parsed.data)) : [];
  } catch {
    return [];
  }
}

export function toShotDto(row: typeof shots.$inferSelect) {
  const {
    keyframePromptsJson: _ignored,
    projectAssetIdsJson: _ignoredAssets,
    ...rest
  } = row;
  return {
    ...rest,
    reviewStatus: (row.reviewStatus || "unreviewed") as ShotReviewStatus,
    reviewNote: row.reviewNote ?? "",
    reviewUpdatedAt: row.reviewUpdatedAt ?? null,
    keyframePrompts: parseShotKeyframePrompts(row),
    projectAssetIds: parseShotProjectAssetIds(row),
  };
}

/** Shot row fields derived from a storyboard plan item. */
export function shotFieldsFromPlan(plan: StoryboardShotPlan, fps: number) {
  const hasChars = plan.characterIds.length > 0;
  const plannedMode = plan.mode ?? "i2v";
  const mode: ShotMode =
    plannedMode === "ref2va"
      ? hasChars
        ? "ref2va"
        : "t2v"
      : "i2v";
  const normalizedKeyframes = normalizeShotKeyframePrompts({
    imagePrompt: plan.imagePrompt ?? "",
    keyframePrompts: plan.keyframes?.map((k) => ({
      role: k.role,
      ...(k.role === "middle" ? { position: k.position } : {}),
      prompt: k.prompt,
    })),
    mode,
  });
  return {
    sortOrder: Math.max(0, plan.order - 1),
    name: `镜 ${plan.order}：${plan.title}`,
    imagePrompt: getFirstKeyframePrompt(normalizedKeyframes, plan.imagePrompt ?? ""),
    keyframePromptsJson: JSON.stringify(normalizedKeyframes),
    projectAssetIdsJson: JSON.stringify(Array.from(new Set(plan.projectAssetIds ?? []))),
    prompt: plan.videoPrompt,
    subtitle: plan.subtitle ?? "",
    mode,
    continueFromPrev: Boolean(plan.continueFromPrev),
    length: durationSecToH3Frames(plan.durationSec, fps),
  };
}
