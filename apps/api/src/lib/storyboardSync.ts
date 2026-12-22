import {
  durationSecToFrames,
  type ShotMode,
  type StoryboardShotPlan,
} from "@storyloom/shared";

/** Shot row fields derived from a storyboard plan item. */
export function shotFieldsFromPlan(plan: StoryboardShotPlan, fps: number) {
  const hasChars = plan.characterIds.length > 0;
  const mode: ShotMode =
    (plan.mode ?? "i2v") === "ref2va"
      ? hasChars
        ? "ref2va"
        : "t2v"
      : plan.imageAssetId
        ? "i2v"
        : hasChars
          ? "ref2va"
          : "t2v";
  return {
    name: `镜 ${plan.order}：${plan.title}`,
    prompt: plan.videoPrompt,
    subtitle: plan.subtitle ?? "",
    mode,
    length: durationSecToFrames(plan.durationSec, fps),
  };
}
