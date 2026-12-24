import {
  getCharacterAvatarImage,
  getCharacterDefaultPortraitImage,
  type Character,
  type ProjectCastMember,
} from "@storyloom/shared";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DEFAULT_PORTRAIT_VALUE = "__default__";

interface CharacterCastEditorProps {
  characters: Character[];
  cast: ProjectCastMember[];
  onChange: (next: ProjectCastMember[]) => void;
  emptyHint?: string;
}

export function CharacterCastEditor({
  characters,
  cast,
  onChange,
  emptyHint = "角色库暂无角色，可先在左侧「角色库」创建角色。",
}: CharacterCastEditorProps) {
  if (characters.length === 0) {
    return (
      <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
        {emptyHint}
      </p>
    );
  }

  const castByCharId = new Map(cast.map((m) => [m.characterId, m]));

  const toggleCharacter = (character: Character) => {
    if (castByCharId.has(character.id)) {
      onChange(cast.filter((m) => m.characterId !== character.id));
    } else {
      const defPortrait = getCharacterDefaultPortraitImage(character);
      onChange([
        ...cast,
        {
          characterId: character.id,
          portraitImageId: defPortrait?.id ?? null,
        },
      ]);
    }
  };

  const updateMember = (
    characterId: string,
    patch: Partial<Pick<ProjectCastMember, "portraitImageId">>
  ) => {
    onChange(
      cast.map((m) => (m.characterId === characterId ? { ...m, ...patch } : m))
    );
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        {characters.map((ch) => {
          const active = castByCharId.has(ch.id);
          const avatar = getCharacterAvatarImage(ch);
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => toggleCharacter(ch)}
              className={`flex items-center gap-2 rounded-lg border p-1.5 text-left transition ${
                active
                  ? "border-primary bg-primary/8"
                  : "hover:bg-muted/60"
              }`}
            >
              <div className="size-6 shrink-0 overflow-hidden rounded bg-muted">
                {avatar?.assetUrl ? (
                  <CharacterAvatar image={avatar} alt={ch.name} />
                ) : (
                  <div className="flex size-full items-center justify-center text-[10px] text-muted-foreground">
                    {ch.name.slice(0, 1)}
                  </div>
                )}
              </div>
              <span className="truncate text-xs font-medium">{ch.name}</span>
            </button>
          );
        })}
      </div>

      {cast.length > 0 && (
        <div className="space-y-2 pt-1">
          {cast.map((member) => {
            const ch = characters.find((c) => c.id === member.characterId);
            if (!ch) return null;
            const portraits = ch.images.filter((i) => i.kind === "portrait");
            const defPortrait = getCharacterDefaultPortraitImage(ch);
            const effectivePortrait =
              portraits.find((p) => p.id === member.portraitImageId) ??
              defPortrait;

            return (
              <div
                key={ch.id}
                className="flex items-center gap-2 rounded-lg border bg-muted/20 p-2"
              >
                {effectivePortrait?.assetUrl ? (
                  <img
                    src={effectivePortrait.assetUrl}
                    alt="定妆照"
                    title={`定妆照：${effectivePortrait.label}`}
                    className="aspect-video h-8 shrink-0 rounded border bg-muted object-contain"
                  />
                ) : (
                  <div className="flex aspect-video h-8 shrink-0 items-center justify-center rounded border border-dashed bg-muted text-[9px] text-muted-foreground">
                    无图
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="truncate text-xs font-medium">{ch.name}</div>
                  {portraits.length > 0 ? (() => {
                    const defaultLabel = `定妆：角色默认${defPortrait?.label ? `（${defPortrait.label}）` : ""}`;
                    const selectedIdx = member.portraitImageId
                      ? portraits.findIndex((img) => img.id === member.portraitImageId)
                      : -1;
                    const selectedLabel =
                      selectedIdx >= 0
                        ? `定妆：${portraits[selectedIdx].label || `定妆照 ${selectedIdx + 1}`}`
                        : defaultLabel;
                    return (
                      <Select
                        value={member.portraitImageId ?? DEFAULT_PORTRAIT_VALUE}
                        onValueChange={(value) =>
                          updateMember(ch.id, {
                            portraitImageId:
                              !value || value === DEFAULT_PORTRAIT_VALUE
                                ? null
                                : value,
                          })
                        }
                      >
                        <SelectTrigger
                          size="sm"
                          className="h-6 w-full bg-background px-1.5 text-[11px]"
                        >
                          <SelectValue>{selectedLabel}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem
                            value={DEFAULT_PORTRAIT_VALUE}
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
                  })() : (
                    <div className="text-[10px] text-muted-foreground/75">
                      暂无定妆照
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
