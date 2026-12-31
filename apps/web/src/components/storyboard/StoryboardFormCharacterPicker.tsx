import { CharacterAvatar } from "@/components/CharacterAvatar";
import {
  getCharacterAvatarImage,
  getCharacterSubtitle,
  resolveCharacterStyling,
  type Character,
  type CharacterStyling,
  type Project,
} from "@storyloom/shared";
import { UserPlus, Users } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardFormCharacterPickerProps {
  project: Project;
  characters: Character[];
  selectedCharIds: string[];
  characterStylingMap: Record<string, CharacterStyling>;
  onToggleCharacter: (id: string) => void;
  onChangeCharacterStyling: (
    characterId: string,
    patch: Partial<CharacterStyling>
  ) => void;
  onClearCharacters: () => void;
  onOpenAddCharacter?: () => void;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

export function StoryboardFormCharacterPicker({
  project,
  characters,
  selectedCharIds,
  characterStylingMap,
  onToggleCharacter,
  onChangeCharacterStyling,
  onClearCharacters,
  onOpenAddCharacter,
  onPreviewImage,
}: StoryboardFormCharacterPickerProps) {
  const projectCastByCharId = new Map(
    (project.cast ?? []).map((m) => [m.characterId, m])
  );
  const charactersById = new Map(characters.map((c) => [c.id, c]));
  const selectableCharacters: Array<{ character: Character; isLegacy: boolean }> =
    [];
  const seenCharIds = new Set<string>();
  for (const member of project.cast ?? []) {
    if (seenCharIds.has(member.characterId)) continue;
    const ch = charactersById.get(member.characterId);
    if (ch) {
      seenCharIds.add(ch.id);
      selectableCharacters.push({ character: ch, isLegacy: false });
    }
  }
  for (const id of selectedCharIds) {
    if (seenCharIds.has(id)) continue;
    const ch = charactersById.get(id);
    if (ch) {
      seenCharIds.add(ch.id);
      selectableCharacters.push({ character: ch, isLegacy: true });
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label className="flex items-center gap-1 text-xs">
          <Users className="size-3.5" />
          本集出场角色 ({selectedCharIds.length})
        </Label>
        <div className="flex items-center gap-2">
          {onOpenAddCharacter && (
            <button
              type="button"
              className="flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
              onClick={onOpenAddCharacter}
            >
              <UserPlus className="size-3" />
              添加角色
            </button>
          )}
          {selectedCharIds.length > 0 && (
            <button
              type="button"
              className="text-[11px] text-muted-foreground hover:text-foreground"
              onClick={onClearCharacters}
            >
              清空
            </button>
          )}
        </div>
      </div>

      {selectableCharacters.length === 0 ? (
        <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
          本项目暂未关联角色，点击上方「添加角色」引入或新建，或直接无角色生成。
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
          {selectableCharacters.map(({ character: ch, isLegacy }) => {
            const active = selectedCharIds.includes(ch.id);
            const thumb = getCharacterAvatarImage(ch);
            const subtitle = getCharacterSubtitle(ch);
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onToggleCharacter(ch.id)}
                className={`flex items-center gap-2 rounded-lg border p-1.5 text-left transition ${
                  active
                    ? "border-primary bg-primary/8"
                    : "hover:bg-muted/60"
                }`}
              >
                <div className="size-7 shrink-0 overflow-hidden rounded bg-muted">
                  {thumb?.assetUrl ? (
                    <CharacterAvatar image={thumb} alt={ch.name} />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[10px] text-muted-foreground">
                      {ch.name.slice(0, 1)}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="truncate text-xs font-medium">
                      {ch.name}
                    </span>
                    {isLegacy && (
                      <span className="shrink-0 rounded bg-muted px-1 text-[9px] text-muted-foreground">
                        已引用
                      </span>
                    )}
                  </div>
                  {subtitle && (
                    <div className="truncate text-[10px] text-muted-foreground">
                      {subtitle}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selectedCharIds.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="text-[11px] font-medium text-muted-foreground">
            本集角色定妆照
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {selectedCharIds.map((charId) => {
              const ch = characters.find((c) => c.id === charId);
              if (!ch) return null;
              const portraits = ch.images.filter((i) => i.kind === "portrait");
              if (portraits.length === 0) return null;
              const projectCast = projectCastByCharId.get(charId);
              const epStyling = characterStylingMap[charId];
              const inherited = resolveCharacterStyling(ch, {
                projectCast,
              });
              const current = resolveCharacterStyling(ch, {
                projectCast,
                episodeStyling: epStyling,
              });
              const inheritLabel = projectCast ? "继承项目" : "角色默认";

              return (
                <div
                  key={charId}
                  className="flex items-center gap-2 rounded-lg border bg-muted/20 p-1.5"
                >
                  {current.portraitImage?.assetUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewImage({
                          key: `form-char:${charId}`,
                          url: current.portraitImage!.assetUrl!,
                          title: `${ch.name} · ${current.portraitImage!.label || "定妆照"}`,
                          subtitle: "人物定妆照",
                        })
                      }
                      title="点击放大查看定妆照"
                      className="aspect-video h-8 shrink-0 overflow-hidden rounded border bg-muted hover:border-primary"
                    >
                      <img
                        src={current.portraitImage.assetUrl}
                        alt="定妆照"
                        className="size-full object-contain"
                      />
                    </button>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="truncate text-[11px] font-medium">
                      {ch.name}
                    </div>
                    {(() => {
                      const INHERIT_VALUE = "__inherit__";
                      const defaultLabel = `定妆：${inheritLabel}${
                        inherited.portraitImage?.label
                          ? `（${inherited.portraitImage.label}）`
                          : ""
                      }`;
                      const selectedIdx = epStyling?.portraitImageId
                        ? portraits.findIndex(
                            (img) => img.id === epStyling.portraitImageId
                          )
                        : -1;
                      const selectedLabel =
                        selectedIdx >= 0
                          ? `定妆：${portraits[selectedIdx].label || `定妆照 ${selectedIdx + 1}`}`
                          : defaultLabel;
                      return (
                        <Select
                          value={epStyling?.portraitImageId ?? INHERIT_VALUE}
                          onValueChange={(value) =>
                            onChangeCharacterStyling(charId, {
                              portraitImageId:
                                !value || value === INHERIT_VALUE
                                  ? null
                                  : value,
                            })
                          }
                        >
                          <SelectTrigger
                            size="sm"
                            title="本集定妆照"
                            className="h-5 w-full bg-background px-1.5 text-[10px]"
                          >
                            <SelectValue>{selectedLabel}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem
                              value={INHERIT_VALUE}
                              className="text-xs"
                            >
                              {defaultLabel}
                            </SelectItem>
                            {portraits.map((img, idx) => (
                              <SelectItem
                                key={img.id}
                                value={img.id}
                                className="text-xs"
                              >
                                定妆：{img.label || `定妆照 ${idx + 1}`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
