import type { CharacterImage } from "@storyloom/shared";

type ImageKindLike = Pick<CharacterImage, "kind"> | null | undefined;

/** 定妆照统一按 16:9 横版三视图展示，其余（真实照片 / 头像）保持方形。 */
export function imageAspectClass(img: ImageKindLike): string {
  return img?.kind === "portrait" ? "aspect-video" : "aspect-square";
}

/** 定妆照完整显示不裁切，其余图片铺满裁切。 */
export function imageFitClass(img: ImageKindLike): string {
  return img?.kind === "portrait" ? "object-contain" : "object-cover";
}
