import { useMemo, useState } from "react";
import {
  getCharacterAvatarImage,
  getCharacterDefaultPortraitImage,
  type Character,
  type ProjectCastMember,
} from "@storyloom/shared";
import { Check, Search, X } from "lucide-react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Input } from "@/components/ui/input";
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
  const [query, setQuery] = useState("");

  const castByCharId = useMemo(
    () => new Map(cast.map((m) => [m.characterId, m])),
    [cast]
  );

  const filteredCharacters = useMemo(() => {
    const kw = query.trim().toLowerCase();
    if (!kw) return characters;
    return characters.filter(
      (ch) =>
        ch.name.toLowerCase().includes(kw) ||
        ch.summary.toLowerCase().includes(kw)
    );
  }, [characters, query]);

  if (characters.length === 0) {
    return (
      <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
        {emptyHint}
      </p>
    );
  }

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
    <div className="@container space-y-3">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`搜索全局角色（共 ${characters.length} 人）...`}
              className="h-7 pr-6 pl-7 text-xs"
            />
            {query && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
            已选 {cast.length}/{characters.length}
          </span>
        </div>

        <div className="max-h-40 overflow-y-auto rounded-lg border bg-muted/15 p-1.5">
          {filteredCharacters.length === 0 ? (
            <div className="py-5 text-center text-xs text-muted-foreground">
              没有匹配「{query.trim()}」的角色
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 @[420px]:grid-cols-3">
              {filteredCharacters.map((ch) => {
                const active = castByCharId.has(ch.id);
                const avatar = getCharacterAvatarImage(ch);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleCharacter(ch)}
                    title={ch.name}
                    className={`flex items-center gap-1.5 rounded-md border px-1.5 py-1 text-left transition ${
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-transparent bg-background/80 hover:border-border hover:bg-muted/60"
                    }`}
                  >
                    <div className="size-5 shrink-0 overflow-hidden rounded bg-muted">
                      {avatar?.assetUrl ? (
                        <CharacterAvatar image={avatar} alt={ch.name} />
                      ) : (
                        <div className="flex size-full items-center justify-center text-[10px] text-muted-foreground">
                          {ch.name.slice(0, 1)}
                        </div>
                      )}
                    </div>
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                      {ch.name}
                    </span>
                    {active && (
                      <Check className="size-3 shrink-0 text-primary" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {cast.length > 0 && (
        <div className="space-y-1.5 border-t pt-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>常驻默认造型</span>
            <span className="tabular-nums">{cast.length} 人</span>
          </div>
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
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
                  className="flex items-center gap-2 rounded-lg border bg-muted/20 px-2 py-1.5"
                >
                  {effectivePortrait?.assetUrl ? (
                    <img
                      src={effectivePortrait.assetUrl}
                      alt="定妆照"
                      title={`定妆照：${effectivePortrait.label}`}
                      className="aspect-video h-7 shrink-0 rounded border bg-muted object-contain"
                    />
                  ) : (
                    <div className="flex aspect-video h-7 shrink-0 items-center justify-center rounded border border-dashed bg-muted text-[9px] text-muted-foreground">
                      无图
                    </div>
                  )}

                  <span className="min-w-0 flex-1 truncate text-xs font-medium">
                    {ch.name}
                  </span>

                  {portraits.length > 0 ? (() => {
                    const defaultLabel = `角色默认${defPortrait?.label ? `（${defPortrait.label}）` : ""}`;
                    const selectedIdx = member.portraitImageId
                      ? portraits.findIndex((img) => img.id === member.portraitImageId)
                      : -1;
                    const selectedLabel =
                      selectedIdx >= 0
                        ? portraits[selectedIdx].label || `定妆照 ${selectedIdx + 1}`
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
                          className="h-6 w-36 shrink-0 bg-background px-2 text-[11px] @[420px]:w-44"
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
                              {img.label || `定妆照 ${idx + 1}`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    );
                  })() : (
                    <span className="shrink-0 text-[10px] text-muted-foreground/75">
                      暂无定妆照
                    </span>
                  )}

                  <button
                    type="button"
                    aria-label={`移除 ${ch.name}`}
                    title={`从常驻角色移除 ${ch.name}`}
                    onClick={() => toggleCharacter(ch)}
                    className="shrink-0 rounded p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
