import { useEffect, useState } from "react";
import {
  MAX_REFERENCE_IMAGES,
  type Character,
  type CharacterImageKind,
} from "@storyloom/shared";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { CharacterImageGroupSection } from "./CharacterImagesSection";
import { CharacterPromptsSection } from "./CharacterPromptsSection";
import { NodeImagePicker } from "./NodeImagePicker";

interface CharacterInspectorProps {
  character: Character;
  deepseekConfigured?: boolean;
  /** Set when inspecting a canvas node (enables the ref image picker). */
  nodeImageIds?: string[];
  nodeImageId?: string;
  onSelectNodeImages?: (imageIds: string[] | undefined) => void;
  onRemoveNode?: () => void;
  onUpdateCharacter: (
    id: string,
    patch: { name?: string; description?: string; outfit?: string }
  ) => void;
  onGeneratePrompts: (
    characterId: string,
    data: { hint?: string }
  ) => Promise<Character>;
  onUploadImage: (
    characterId: string,
    file: File,
    label: string,
    kind: CharacterImageKind
  ) => Promise<void>;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
}

export function CharacterInspector({
  character,
  deepseekConfigured = true,
  nodeImageIds,
  nodeImageId,
  onSelectNodeImages,
  onRemoveNode,
  onUpdateCharacter,
  onGeneratePrompts,
  onUploadImage,
  onSetDefaultImage,
  onDeleteImage,
}: CharacterInspectorProps) {
  const [name, setName] = useState(character.name);
  const [description, setDescription] = useState(character.description);
  const [outfit, setOutfit] = useState(character.outfit);

  useEffect(() => {
    setName(character.name);
    setDescription(character.description);
    setOutfit(character.outfit);
  }, [character.id, character.name, character.description, character.outfit]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">
            {onSelectNodeImages ? "角色节点 / 全局角色" : "角色设定"}
          </h3>
          <p className="font-mono text-[11px] text-muted-foreground">
            {character.id}
          </p>
        </div>
        {onRemoveNode && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive"
            title="从画布移除"
            onClick={onRemoveNode}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>

      {onSelectNodeImages && character.images.length > 0 && (
        <NodeImagePicker
          character={character}
          imageIds={nodeImageIds}
          imageId={nodeImageId}
          onChange={onSelectNodeImages}
        />
      )}

      <div className="space-y-1.5">
        <Label className="text-xs">角色名</Label>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name.trim() && name.trim() !== character.name) {
              onUpdateCharacter(character.id, { name: name.trim() });
            }
          }}
          className="h-8 text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">穿搭描述</Label>
        <Input
          value={outfit}
          onChange={(e) => setOutfit(e.target.value)}
          onBlur={() => {
            if (outfit !== character.outfit) {
              onUpdateCharacter(character.id, { outfit });
            }
          }}
          placeholder="如：亮橙卫衣、藏青夹克..."
          className="h-8 text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">角色设定</Label>
        <Textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== character.description) {
              onUpdateCharacter(character.id, { description });
            }
          }}
          placeholder="性格、外貌特征、备注..."
          className="text-xs"
        />
      </div>

      <Separator />

      <CharacterImageGroupSection
        kind="reference"
        character={character}
        maxCount={MAX_REFERENCE_IMAGES}
        enableWindowPaste
        onUploadImage={onUploadImage}
        onSetDefaultImage={onSetDefaultImage}
        onDeleteImage={onDeleteImage}
      />

      <Separator />

      <CharacterPromptsSection
        character={character}
        deepseekConfigured={deepseekConfigured}
        onGeneratePrompts={onGeneratePrompts}
      />

      <Separator />

      <CharacterImageGroupSection
        kind="portrait"
        character={character}
        onUploadImage={onUploadImage}
        onSetDefaultImage={onSetDefaultImage}
        onDeleteImage={onDeleteImage}
      />

      <Separator />

      <CharacterImageGroupSection
        kind="detail"
        character={character}
        onUploadImage={onUploadImage}
        onSetDefaultImage={onSetDefaultImage}
        onDeleteImage={onDeleteImage}
      />
    </div>
  );
}
