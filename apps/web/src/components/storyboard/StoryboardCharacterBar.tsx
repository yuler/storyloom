import {
  CHARACTER_IMAGE_KIND_LABELS,
  type Character,
  type StoryboardCharacterRef,
} from "@storyloom/shared";
import { Check, Copy, Files, Image as ImageIcon, Loader2, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface StoryboardCharacterBarProps {
  refs: StoryboardCharacterRef[];
  charactersById: ReadonlyMap<string, Character>;
  copiedKey: string | null;
  busyKey: string | null;
  onCopySheet: () => void;
  onCopyFiles: () => void;
  onCopySingle: (characterId: string, imageUrl: string) => void;
  onSelectImage: (characterId: string, imageId: string) => void;
}

export function StoryboardCharacterBar({
  refs,
  charactersById,
  copiedKey,
  busyKey,
  onCopySheet,
  onCopyFiles,
  onCopySingle,
  onSelectImage,
}: StoryboardCharacterBarProps) {
  if (refs.length === 0) return null;

  const imageCount = refs.filter((r) => r.imageIndex !== null).length;

  return (
    <div className="border-b bg-muted/25 px-4 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="flex items-center gap-1 font-medium">
            <Users className="size-3.5 text-muted-foreground" />
            出场人物参考图
          </span>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
            {imageCount}/{refs.length} 有图
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            ① 先复制人物图贴给 Gemini → ② 再复制完整 Prompt 发送，编号自动对应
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
          const allImages = fullChar?.images ?? [];
          const singleKey = `char_${ref.character.id}`;
          const imageUrl = ref.image?.assetUrl;

          return (
            <div
              key={ref.character.id}
              className="flex items-center gap-2 rounded-lg border bg-background px-2 py-1.5 text-xs"
            >
              <div className="relative size-10 shrink-0 overflow-hidden rounded bg-muted">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={ref.character.name}
                    className="size-full object-cover"
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-[10px] text-muted-foreground">
                    无图
                  </div>
                )}
                {ref.imageIndex !== null && (
                  <span className="absolute left-0.5 top-0.5 rounded bg-black/75 px-1 text-[9px] font-semibold leading-tight text-white">
                    图{ref.imageIndex}
                  </span>
                )}
              </div>

              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="max-w-[96px] truncate font-medium">
                    {ref.character.name}
                  </span>
                  {imageUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={busyKey !== null}
                      className="h-5 gap-0.5 px-1 text-[10px]"
                      onClick={() => onCopySingle(ref.character.id, imageUrl)}
                    >
                      {copiedKey === singleKey ? (
                        <>
                          <Check className="size-2.5 text-emerald-600" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="size-2.5" />
                          复制图
                        </>
                      )}
                    </Button>
                  )}
                </div>

                {allImages.length > 1 && ref.image ? (
                  <select
                    value={ref.image.id}
                    onChange={(e) =>
                      onSelectImage(ref.character.id, e.target.value)
                    }
                    className="h-5 max-w-[150px] rounded border bg-background px-1 text-[10px] text-muted-foreground"
                  >
                    {(() => {
                      const portraits = allImages.filter(
                        (i) => i.kind === "portrait"
                      );
                      const outfits = (fullChar?.outfits ?? [])
                        .map((o) => ({
                          id: o.id,
                          name: o.name,
                          images: allImages.filter(
                            (i) => i.kind === "outfit" && i.outfitId === o.id
                          ),
                        }))
                        .filter((g) => g.images.length > 0);
                      const others = allImages.filter(
                        (i) => i.kind === "real" || i.kind === "avatar"
                      );
                      return (
                        <>
                          {portraits.length > 0 && (
                            <optgroup label="人物定妆照">
                              {portraits.map((img, idx) => (
                                <option key={img.id} value={img.id}>
                                  {img.label || `定妆照 ${idx + 1}`}
                                  {img.isDefault ? "（默认）" : ""}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {outfits.map((g) => (
                            <optgroup key={g.id} label={`服装：${g.name}`}>
                              {g.images.map((img, idx) => (
                                <option key={img.id} value={img.id}>
                                  {img.label || `${g.name} ${idx + 1}`}
                                  {img.isDefault ? "（默认）" : ""}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                          {others.length > 0 && (
                            <optgroup label="真实照 / 头像">
                              {others.map((img, idx) => (
                                <option key={img.id} value={img.id}>
                                  {img.label ||
                                    `${CHARACTER_IMAGE_KIND_LABELS[img.kind]} ${idx + 1}`}
                                  {img.isDefault ? "（默认）" : ""}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </>
                      );
                    })()}
                  </select>
                ) : (
                  <div className="text-[10px] text-muted-foreground">
                    {ref.image
                      ? ref.image.label ||
                        CHARACTER_IMAGE_KIND_LABELS[ref.image.kind]
                      : "暂无设定图（按文字）"}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
