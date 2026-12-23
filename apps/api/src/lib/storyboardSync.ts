import {
  durationSecToFrames,
  type ShotMode,
  type StoryboardShotPlan,
} from "@storyloom/shared";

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
  return {
    sortOrder: Math.max(0, plan.order - 1),
    name: `镜 ${plan.order}：${plan.title}`,
    imagePrompt: plan.imagePrompt ?? "",
    prompt: plan.videoPrompt,
    subtitle: plan.subtitle ?? "",
    mode,
    length: durationSecToFrames(plan.durationSec, fps),
  };
}
