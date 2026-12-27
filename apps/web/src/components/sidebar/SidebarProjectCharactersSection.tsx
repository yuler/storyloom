import { getCharacterAvatarImage, type Character } from "@storyloom/shared";
import { GripVertical, Plus, UserMinus, UserPlus } from "lucide-react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Button } from "@/components/ui/button";
import { CHARACTER_DND_MIME } from "@/types/canvas";

interface SidebarProjectCharactersSectionProps {
  projectId: string;
  projectCharacters: Character[];
  isProjectCharacterSection: boolean;
  activeCharacterId: string | null;
  onOpenPicker: () => void;
  onCreateCharacter: () => void;
  onSelectProjectCharacter: (projectId: string, characterId: string) => void;
  onRemoveProjectCharacter: (
    projectId: string,
    characterId: string
  ) => Promise<void>;
}

export function SidebarProjectCharactersSection({
  projectId,
  projectCharacters,
  isProjectCharacterSection,
  activeCharacterId,
  onOpenPicker,
  onCreateCharacter,
  onSelectProjectCharacter,
  onRemoveProjectCharacter,
}: SidebarProjectCharactersSectionProps) {
  return (
    <div className="space-y-1 border-t pt-3">
      <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
        <span>本项目角色 · {projectCharacters.length}</span>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            title="从全局角色库引入"
            onClick={onOpenPicker}
          >
            <UserPlus className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="新建角色（入库并加入本项目）"
            onClick={onCreateCharacter}
          >
            <Plus className="size-3.5" />
          </Button>
        </div>
      </div>

      {projectCharacters.length === 0 ? (
        <div className="space-y-1.5 rounded-lg border border-dashed px-2.5 py-3 text-center">
          <p className="text-[11px] text-muted-foreground">尚未关联项目角色</p>
          <div className="flex items-center justify-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[11px]"
              onClick={onOpenPicker}
            >
              引入角色
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-6 px-2 text-[11px]"
              onClick={onCreateCharacter}
            >
              新建
            </Button>
          </div>
        </div>
      ) : (
        <>
          {projectCharacters.map((character) => {
            const image = getCharacterAvatarImage(character);
            const isActive =
              isProjectCharacterSection && activeCharacterId === character.id;
            return (
              <div
                key={character.id}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(CHARACTER_DND_MIME, character.id);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                className={`group flex cursor-grab items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-[13px] active:cursor-grabbing ${
                  isActive
                    ? "bg-accent font-medium text-primary"
                    : "hover:bg-muted"
                }`}
              >
                <button
                  type="button"
                  title={`${character.name} · 点击编辑或拖入画布`}
                  onClick={() =>
                    onSelectProjectCharacter(projectId, character.id)
                  }
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <div className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-full border bg-accent text-xs text-primary">
                    {image?.assetUrl ? (
                      <CharacterAvatar image={image} alt="" />
                    ) : (
                      character.name.slice(0, 1)
                    )}
                  </div>
                  <span className="truncate">{character.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onRemoveProjectCharacter(projectId, character.id)
                  }
                  className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-destructive"
                  title="移出本项目（保留在全局角色库）"
                >
                  <UserMinus className="size-3.5" />
                </button>
                <GripVertical className="size-3.5 shrink-0 text-muted-foreground/50" />
              </div>
            );
          })}
          <p className="px-1 pt-0.5 text-[11px] text-muted-foreground">
            拖动角色到画布即可引用
          </p>
        </>
      )}
    </div>
  );
}
