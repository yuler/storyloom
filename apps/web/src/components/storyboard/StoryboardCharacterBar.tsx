import {
  resolveCharacterStyling,
  type Character,
  type CharacterStyling,
  type ProjectCastMember,
  type StoryboardCharacterImageSlot,
  type StoryboardCharacterRef,
} from "@storyloom/shared";
import {
  Check,
  Copy,
  Files,
  Image as ImageIcon,
  Loader2,
  Shirt,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface StoryboardCharacterBarProps {
  refs: StoryboardCharacterRef[];
  allSlots: StoryboardCharacterImageSlot[];
  charactersById: ReadonlyMap<string, Character>;
  projectCast?: readonly ProjectCastMember[];
  characterStylingMap?: Readonly<Record<string, CharacterStyling>>;
  copiedKey: string | null;
  busyKey: string | null;
  onCopySheet: () => void;
  onCopyFiles: () => void;
  onCopySingle: (copyKey: string, imageUrl: string) => void;
  onSelectStyling: (
    characterId: string,
    patch: Partial<CharacterStyling>
  ) => void;
}

function outfitLabel(character: Character, imageId: string, idx: number): string {
  const img = character.images.find((i) => i.id === imageId);
  if (!img) return `服装 ${idx + 1}`;
  if (img.outfitId) {
    const matched = character.outfits.find((o) => o.id === img.outfitId);
    if (matched?.name?.trim()) return matched.name.trim();
  }
  return img.label?.trim() || `服装 ${idx + 1}`;
}

export function StoryboardCharacterBar({
  refs,
  allSlots,
  charactersById,
  projectCast,
  characterStylingMap,
  copiedKey,
  busyKey,
  onCopySheet,
  onCopyFiles,
  onCopySingle,
  onSelectStyling,
}: StoryboardCharacterBarProps) {
  if (refs.length === 0) return null;

  const imageCount = allSlots.length;
  const overrideSlots = allSlots.filter((s) => s.isShotOverride);
  const castByCharId = new Map(
    (projectCast ?? []).map((m) => [m.characterId, m])
  );

  return (
    <div className="border-b bg-muted/25 px-4 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="flex items-center gap-1 font-medium">
            <Users className="size-3.5 text-muted-foreground" />
            出场人物参考图（定妆照 + 服装照）
          </span>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
            共 {imageCount} 张图
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            ① 先复制人物图贴给 Gemini → ② 再复制完整 Prompt 发送，定妆与服装编号自动对应
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={imageCount === 0 || busyKey !== null}
            className="h-7 gap-1.5 px-2.5 text-[11px]"
            onClick={onCopySheet}
          >
            {busyKey === "__sheet__" ? (
              <Loader2 className="size-3 animate-spin" />
            ) : copiedKey === "__sheet__" ? (
              <Check className="size-3 text-emerald-600" />
            ) : (
              <ImageIcon className="size-3" />
            )}
            {copiedKey === "__sheet__"
              ? "已复制人物参考合图"
              : "一键复制人物参考合图"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={imageCount === 0 || busyKey !== null}
            className="h-7 gap-1.5 px-2.5 text-[11px]"
            onClick={onCopyFiles}
            title="通过本机 wl-copy 写入多文件剪贴板，在 Gemini 中 Ctrl+V 一次粘贴多张原图"
          >
            {busyKey === "__files__" ? (
              <Loader2 className="size-3 animate-spin" />
            ) : copiedKey === "__files__" ? (
              <Check className="size-3 text-emerald-600" />
            ) : (
              <Files className="size-3" />
            )}
            {copiedKey === "__files__" ? "已复制多张原图" : "复制多张原图"}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {refs.map((ref) => {
          const fullChar = charactersById.get(ref.character.id);
          const portraits = (fullChar?.images ?? []).filter(
            (i) => i.kind === "portrait"
          );
          const outfits = (fullChar?.images ?? []).filter(
            (i) => i.kind === "outfit"
          );
          const epStyling = characterStylingMap?.[ref.character.id];
          const projectMember = castByCharId.get(ref.character.id);
          const inherited = fullChar
            ? resolveCharacterStyling(fullChar, { projectCast: projectMember })
            : null;
          const inheritLabel = projectMember ? "项目默认" : "角色默认";

          return (
            <div
              key={ref.character.id}
              className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-xs"
            >
              <div className="flex items-center gap-1 shrink-0">
                {ref.portraitImage?.assetUrl ? (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() =>
                      onCopySingle(
                        `char_p_${ref.character.id}`,
                        ref.portraitImage!.assetUrl!
                      )
                    }
                    title="点击复制定妆照"
                    className="group relative size-10 overflow-hidden rounded border bg-muted"
                  >
                    <img
                      src={ref.portraitImage.assetUrl}
                      alt={`${ref.character.name} 定妆照`}
                      className="size-full object-cover"
                    />
                    {ref.portraitImageIndex !== null && (
                      <span className="absolute left-0.5 top-0.5 rounded bg-black/75 px-1 text-[9px] font-semibold leading-tight text-white">
                        图{ref.portraitImageIndex}
                      </span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-[8px] leading-tight text-white">
                      {copiedKey === `char_p_${ref.character.id}`
                        ? "已复制"
                        : "定妆"}
                    </span>
                  </button>
                ) : (
                  <div className="flex size-10 items-center justify-center rounded border border-dashed bg-muted/50 text-[9px] text-muted-foreground">
                    无定妆
                  </div>
                )}

                {ref.outfitImage?.assetUrl ? (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() =>
                      onCopySingle(
                        `char_o_${ref.character.id}`,
                        ref.outfitImage!.assetUrl!
                      )
                    }
                    title="点击复制服装照"
                    className="group relative size-10 overflow-hidden rounded border bg-muted"
                  >
                    <img
                      src={ref.outfitImage.assetUrl}
                      alt={`${ref.character.name} 服装照`}
                      className="size-full object-cover"
                    />
                    {ref.outfitImageIndex !== null && (
                      <span className="absolute left-0.5 top-0.5 rounded bg-primary/90 px-1 text-[9px] font-semibold leading-tight text-primary-foreground">
                        图{ref.outfitImageIndex}
                      </span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-[8px] leading-tight text-white">
                      {copiedKey === `char_o_${ref.character.id}`
                        ? "已复制"
                        : "服装"}
                    </span>
                  </button>
                ) : outfits.length > 0 ? (
                  <div className="flex size-10 items-center justify-center rounded border border-dashed bg-muted/50 text-[9px] text-muted-foreground">
                    无服装
                  </div>
                ) : null}
              </div>

              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="max-w-[100px] truncate font-medium">
                    {ref.character.name}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {portraits.length > 0 && (
                    <select
                      value={epStyling?.portraitImageId ?? ""}
                      onChange={(e) =>
                        onSelectStyling(ref.character.id, {
                          portraitImageId: e.target.value || null,
                        })
                      }
                      className="h-5 max-w-[120px] rounded border bg-background px-1 text-[10px] text-muted-foreground"
                      title="切换本集定妆照"
                    >
                      <option value="">
                        定妆：{inheritLabel}
                        {inherited?.portraitImage?.label
                          ? `（${inherited.portraitImage.label}）`
                          : ""}
                      </option>
                      {portraits.map((img, idx) => (
                        <option key={img.id} value={img.id}>
                          定妆：{img.label || `定妆照 ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  )}

                  {outfits.length > 0 && fullChar && (
                    <select
                      value={epStyling?.outfitImageId ?? ""}
                      onChange={(e) =>
                        onSelectStyling(ref.character.id, {
                          outfitImageId: e.target.value || null,
                        })
                      }
                      className="h-5 max-w-[120px] rounded border bg-background px-1 text-[10px] text-muted-foreground"
                      title="切换本集服装"
                    >
                      <option value="">
                        服装：{inheritLabel}
                        {inherited?.outfitImage
                          ? `（${outfitLabel(fullChar, inherited.outfitImage.id, 0)}）`
                          : ""}
                      </option>
                      {outfits.map((img, idx) => (
                        <option key={img.id} value={img.id}>
                          服装：{outfitLabel(fullChar, img.id, idx)}
                        </option>
                      ))}
                    </select>
                  )}

                  {portraits.length === 0 && outfits.length === 0 && (
                    <div className="text-[10px] text-muted-foreground">
                      暂无定妆/服装照（按文字）
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {overrideSlots.map((slot) => (
          <div
            key={`${slot.characterId}::${slot.image.id}`}
            className="flex items-center gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-2 py-1.5 text-xs"
          >
            <div className="relative size-10 shrink-0 overflow-hidden rounded border bg-muted">
              {slot.image.assetUrl && (
                <img
                  src={slot.image.assetUrl}
                  alt={slot.roleLabel}
                  className="size-full object-cover"
                />
              )}
              <span className="absolute left-0.5 top-0.5 rounded bg-primary/90 px-1 text-[9px] font-semibold leading-tight text-primary-foreground">
                图{slot.imageIndex}
              </span>
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1 text-[11px] font-medium">
                <Shirt className="size-3 text-primary" />
                <span className="truncate">{slot.characterName}</span>
                {slot.image.assetUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={busyKey !== null}
                    className="h-4 px-1 text-[9px]"
                    onClick={() =>
                      onCopySingle(
                        `ovr_${slot.image.id}`,
                        slot.image.assetUrl!
                      )
                    }
                  >
                    {copiedKey === `ovr_${slot.image.id}` ? (
                      <Check className="size-2.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-2.5" />
                    )}
                  </Button>
                )}
              </div>
              <div className="text-[10px] text-muted-foreground">
                单镜换装 · {slot.roleLabel}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
