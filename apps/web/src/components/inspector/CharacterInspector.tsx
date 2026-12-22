import {
  getCharacterAvatarImage,
  type Character,
} from "@storyloom/shared";
import { ExternalLink, Shirt, Trash2 } from "lucide-react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { NodeImagePicker } from "./NodeImagePicker";

interface CharacterInspectorProps {
  character: Character;
  nodeImageIds?: string[];
  nodeImageId?: string;
  onSelectNodeImages?: (imageIds: string[] | undefined) => void;
  onRemoveNode?: () => void;
  onOpenCharacter?: (characterId: string) => void;
}

export function CharacterInspector({
  character,
  nodeImageIds,
  nodeImageId,
  onSelectNodeImages,
  onRemoveNode,
  onOpenCharacter,
}: CharacterInspectorProps) {
  const avatar = getCharacterAvatarImage(character);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="size-10 shrink-0 overflow-hidden rounded-lg border bg-muted">
            {avatar?.assetUrl ? (
              <CharacterAvatar image={avatar} alt={character.name} />
            ) : (
              <div className="flex size-full items-center justify-center text-sm font-semibold text-muted-foreground">
                {character.name.slice(0, 1)}
              </div>
            )}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">{character.name}</h3>
            <p className="font-mono text-[10px] text-muted-foreground">
              {character.id}
            </p>
          </div>
        </div>
        {onRemoveNode && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
            title="从画布移除"
            onClick={onRemoveNode}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>

      {onOpenCharacter && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 w-full gap-1.5 text-xs"
          onClick={() => onOpenCharacter(character.id)}
        >
          <ExternalLink className="size-3.5" />
          前往角色库编辑资料与服装
        </Button>
      )}

      {onSelectNodeImages && character.images.length > 0 && (
        <NodeImagePicker
          character={character}
          imageIds={nodeImageIds}
          imageId={nodeImageId}
          onChange={onSelectNodeImages}
        />
      )}

      {onSelectNodeImages && character.images.length === 0 && (
        <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
          该角色还没有上传参考图，请前往角色库上传定妆照或服装照片。
        </p>
      )}

      <Separator />

      <div className="space-y-2.5 text-xs">
        {character.summary && (
          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              简介
            </div>
            <p className="leading-relaxed">{character.summary}</p>
          </div>
        )}

        {character.description && (
          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              角色设定
            </div>
            <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
              {character.description}
            </p>
          </div>
        )}

        {character.outfits.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Shirt className="size-3" />
              服装衣橱（{character.outfits.length}）
            </div>
            <div className="space-y-1.5">
              {character.outfits.map((outfit) => (
                <div
                  key={outfit.id}
                  className="rounded-md border bg-muted/30 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    <span className="truncate">{outfit.name}</span>
                    {outfit.isDefault && (
                      <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                        默认
                      </Badge>
                    )}
                  </div>
                  {outfit.description && (
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                      {outfit.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
