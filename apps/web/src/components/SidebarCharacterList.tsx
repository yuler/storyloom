import { useState } from "react";
import { GripVertical, Trash2, UserPlus } from "lucide-react";
import {
  getCharacterAvatarImage,
  getCharacterSubtitle,
  type Character,
} from "@storyloom/shared";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { moveId } from "@/lib/reorder";
import { CHARACTER_DND_MIME, type SelectionTarget } from "@/types/canvas";

interface SidebarCharacterListProps {
  characters: Character[];
  selection: SelectionTarget;
  onCreate: () => void;
  onSelect: (characterId: string) => void;
  onDelete: (characterId: string) => Promise<void>;
  onReorder: (ids: string[]) => void;
}

export function SidebarCharacterList({
  characters,
  selection,
  onCreate,
  onSelect,
  onDelete,
  onReorder,
}: SidebarCharacterListProps) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);

  const endDrag = () => {
    setDragId(null);
    setDrop(null);
  };
  return (
    <>
      <div className="border-b p-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-8 w-full justify-center gap-1.5 text-xs"
          onClick={onCreate}
        >
          <UserPlus className="size-3.5" />
          新建角色
        </Button>
      </div>

      <div className="border-b bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
        点击角色查看形象和设定
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-1.5 p-2">
          {characters.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              暂无角色，先在上方创建一个角色
            </p>
          )}

          {characters.map((char) => {
            const avatarImg = getCharacterAvatarImage(char);
            const subtitle = getCharacterSubtitle(char);
            const isSelected =
              selection?.kind === "character" && selection.id === char.id;

            return (
              <div
                key={char.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(CHARACTER_DND_MIME, char.id);
                  e.dataTransfer.effectAllowed = "copyMove";
                  setDragId(char.id);
                }}
                onDragOver={(e) => {
                  if (!dragId || dragId === char.id) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const after = e.clientY > rect.top + rect.height / 2;
                  if (drop?.id !== char.id || drop.after !== after) {
                    setDrop({ id: char.id, after });
                  }
                }}
                onDrop={(e) => {
                  if (!dragId || !drop) return;
                  e.preventDefault();
                  const ids = characters.map((c) => c.id);
                  const next = moveId(ids, dragId, drop.id, drop.after);
                  if (next.some((id, i) => id !== ids[i])) onReorder(next);
                  endDrag();
                }}
                onDragEnd={endDrag}
                onClick={() => onSelect(char.id)}
                className={`group flex cursor-grab items-center gap-2 rounded-lg border p-1.5 transition-colors active:cursor-grabbing ${
                  isSelected
                    ? "border-primary bg-primary/5"
                    : "border-border/70 bg-background hover:bg-muted/60"
                } ${dragId === char.id ? "opacity-40" : ""} ${
                  drop?.id === char.id
                    ? drop.after
                      ? "border-b-2 border-b-primary"
                      : "border-t-2 border-t-primary"
                    : ""
                }`}
              >
                <GripVertical className="size-3.5 shrink-0 text-muted-foreground/60" />
                <div className="size-9 shrink-0 overflow-hidden rounded-md bg-muted">
                  {avatarImg?.assetUrl ? (
                    <CharacterAvatar image={avatarImg} alt={char.name} />
                  ) : (
                    <div className="flex size-full items-center justify-center text-xs font-medium text-muted-foreground">
                      {char.name.slice(0, 1)}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium">{char.name}</div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {subtitle || `${char.images.length} 张图片`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void onDelete(char.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-destructive"
                  title="删除角色"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </>
  );
}
