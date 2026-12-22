import {
  getCharacterAvatarImage,
  getCharacterDefaultOutfitImage,
  getCharacterDefaultPortraitImage,
  type Character,
  type ProjectCastMember,
} from "@storyloom/shared";
import { CharacterAvatar } from "@/components/CharacterAvatar";

interface CharacterCastEditorProps {
  characters: Character[];
  cast: ProjectCastMember[];
  onChange: (next: ProjectCastMember[]) => void;
  emptyHint?: string;
}

function getOutfitDisplayLabel(character: Character, imageId: string, idx: number): string {
  const img = character.images.find((i) => i.id === imageId);
  if (!img) return `服装 ${idx + 1}`;
  if (img.outfitId) {
    const matched = character.outfits.find((o) => o.id === img.outfitId);
    if (matched?.name?.trim()) return matched.name.trim();
  }
  return img.label?.trim() || `服装 ${idx + 1}`;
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
      const defOutfit = getCharacterDefaultOutfitImage(character);
      onChange([
        ...cast,
        {
          characterId: character.id,
          portraitImageId: defPortrait?.id ?? null,
          outfitImageId: defOutfit?.id ?? null,
        },
      ]);
    }
  };

  const updateMember = (
    characterId: string,
    patch: Partial<Pick<ProjectCastMember, "portraitImageId" | "outfitImageId">>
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
            const outfits = ch.images.filter((i) => i.kind === "outfit");
            const defPortrait = getCharacterDefaultPortraitImage(ch);
            const defOutfit = getCharacterDefaultOutfitImage(ch);
            const effectivePortrait =
              portraits.find((p) => p.id === member.portraitImageId) ??
              defPortrait;
            const effectiveOutfit =
              outfits.find((o) => o.id === member.outfitImageId) ?? defOutfit;

            return (
              <div
                key={ch.id}
                className="rounded-lg border bg-muted/20 p-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium">{ch.name}</span>
                  <div className="flex items-center gap-1">
                    {effectivePortrait?.assetUrl && (
                      <img
                        src={effectivePortrait.assetUrl}
                        alt="定妆照"
                        title={`定妆照：${effectivePortrait.label}`}
                        className="size-6 rounded border object-cover"
                      />
                    )}
                    {effectiveOutfit?.assetUrl && (
                      <img
                        src={effectiveOutfit.assetUrl}
                        alt="服装照"
                        title={`服装：${effectiveOutfit.label}`}
                        className="size-6 rounded border object-cover"
                      />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="space-y-0.5">
                    <div className="text-[10px] text-muted-foreground">定妆照</div>
                    {portraits.length > 0 ? (
                      <select
                        value={member.portraitImageId ?? ""}
                        onChange={(e) =>
                          updateMember(ch.id, {
                            portraitImageId: e.target.value || null,
                          })
                        }
                        className="h-6 w-full rounded border bg-background px-1 text-[11px]"
                      >
                        <option value="">
                          角色默认
                          {defPortrait?.label ? `（${defPortrait.label}）` : ""}
                        </option>
                        {portraits.map((img, idx) => (
                          <option key={img.id} value={img.id}>
                            {img.label || `定妆照 ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="text-[10px] text-muted-foreground/75">
                        暂无定妆照
                      </div>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    <div className="text-[10px] text-muted-foreground">默认服装</div>
                    {outfits.length > 0 ? (
                      <select
                        value={member.outfitImageId ?? ""}
                        onChange={(e) =>
                          updateMember(ch.id, {
                            outfitImageId: e.target.value || null,
                          })
                        }
                        className="h-6 w-full rounded border bg-background px-1 text-[11px]"
                      >
                        <option value="">
                          角色默认
                          {defOutfit
                            ? `（${getOutfitDisplayLabel(ch, defOutfit.id, 0)}）`
                            : ""}
                        </option>
                        {outfits.map((img, idx) => (
                          <option key={img.id} value={img.id}>
                            {getOutfitDisplayLabel(ch, img.id, idx)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="text-[10px] text-muted-foreground/75">
                        暂无服装照
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
