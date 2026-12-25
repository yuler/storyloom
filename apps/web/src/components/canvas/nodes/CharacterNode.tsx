import { memo } from "react";
import { getCharacterSubtitle } from "@storyloom/shared";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { CharacterFlowNode } from "@/types/canvas";
import { resolveNodeImages } from "@/lib/characterRefs";
import { imageAspectClass, imageFitClass } from "@/lib/characterImageAspect";
import {
  useCanvasCharacter,
  useCanvasCharacterRefsContext,
  useIsNodeHighlighted,
  useIsNodeSelected,
} from "../CanvasContext";

export const CharacterNode = memo(function CharacterNode({
  id,
  data,
  selected: flowSelected,
}: NodeProps<CharacterFlowNode>) {
  const character = useCanvasCharacter(data.characterId);
  const characterRefsContext = useCanvasCharacterRefsContext();
  const isNodeSelected = useIsNodeSelected(id);
  const highlighted = useIsNodeHighlighted(id);
  const selected = flowSelected || isNodeSelected;
  const chosen = resolveNodeImages(character, data, characterRefsContext);
  const chosenImage = chosen[0];

  return (
    <div
      className={`w-52 overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow ${
        highlighted
          ? "border-amber-500 ring-4 ring-amber-400/50"
          : selected
            ? "border-primary ring-2 ring-primary/40"
            : "border-border"
      }`}
    >
      <div className="flex items-center justify-between border-b bg-amber-500/10 px-2.5 py-1.5">
        <span className="flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
          <User className="size-3" />
          角色
        </span>
        {chosenImage && (
          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
            {chosen.length > 1 ? `${chosen.length} 张参考图` : chosenImage.label}
          </Badge>
        )}
      </div>

      <div className="p-2.5">
        <div
          className={`mb-2 w-full overflow-hidden rounded-lg bg-muted ${
            chosen.length > 1 ? "" : imageAspectClass(chosenImage)
          }`}
        >
          {chosen.length > 1 ? (
            <div className="grid grid-cols-2 gap-0.5">
              {chosen.map((img) => (
                <img
                  key={img.id}
                  src={img.assetUrl}
                  alt={img.label}
                  loading="lazy"
                  decoding="async"
                  className={`w-full ${imageAspectClass(img)} ${imageFitClass(img)}`}
                  draggable={false}
                />
              ))}
            </div>
          ) : chosenImage?.assetUrl ? (
            <img
              src={chosenImage.assetUrl}
              alt={character?.name ?? "角色"}
              loading="lazy"
              decoding="async"
              className={`size-full ${imageFitClass(chosenImage)}`}
              draggable={false}
            />
          ) : (
            <div className="flex size-full items-center justify-center text-xs text-muted-foreground">
              {character ? "暂无形象图" : "角色已删除"}
            </div>
          )}
        </div>
        <div className="truncate text-xs font-semibold">
          {character?.name ?? "未知角色"}
        </div>
        {getCharacterSubtitle(character) && (
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {getCharacterSubtitle(character)}
          </div>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-3 !border-2 !border-card !bg-amber-500"
      />
    </div>
  );
});
