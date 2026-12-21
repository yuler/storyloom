import type { CharacterImage } from "@storyloom/shared";

// Square crops in source pixels (left, top, side) for the bundled 1344×756
// character sheets. Key by asset so changing the reference resets the crop.
const headshots: Record<string, [number, number, number]> = {
  ast_2b14f2716c5c: [81, 230, 182],
  ast_a76c71fcb68d: [124, 70, 270],
  ast_53cbd694d0bc: [513, 58, 354],
  ast_bd49ec6a1a39: [77, 48, 338],
  ast_d2163b0d3d87: [545, 48, 342],
  ast_67db5d09dd2c: [513, 61, 342],
};

export function CharacterAvatar({
  image,
  alt,
}: {
  image: Pick<CharacterImage, "assetId" | "assetUrl">;
  alt: string;
}) {
  const crop = headshots[image.assetId];
  if (!crop) {
    return (
      <img
        src={image.assetUrl}
        alt={alt}
        draggable={false}
        className="size-full object-cover"
      />
    );
  }

  const [left, top, side] = crop;
  return (
    <span className="relative block size-full overflow-hidden">
      <img
        src={image.assetUrl}
        alt={alt}
        draggable={false}
        className="absolute max-w-none"
        style={{
          width: `${(1344 / side) * 100}%`,
          left: `${(-left / side) * 100}%`,
          top: `${(-top / side) * 100}%`,
        }}
      />
    </span>
  );
}
