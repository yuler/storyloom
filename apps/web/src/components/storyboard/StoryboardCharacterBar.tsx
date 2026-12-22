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
  Files,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Users,
  ZoomIn,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface StoryboardPreviewImage {
  url: string;
  title: string;
  subtitle?: string;
}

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
  onPreviewImage: (image: StoryboardPreviewImage) => void;
  onSelectStyling: (
    characterId: string,
    patch: Partial<CharacterStyling>
  ) => void;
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
  onPreviewImage,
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
            出场人物参考图（定妆照）
          </span>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
            共 {imageCount} 张图
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            ① 先复制人物图贴给 Gemini → ② 再复制完整 Prompt 发送，定妆编号自动对应（点击图片可放大查看）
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
            title="写入系统多文件剪贴板（Windows / Linux 支持多图；macOS 多图请使用「一键复制人物参考合图」）"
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

      <div className="flex flex-wrap gap-2.5">
        {refs.map((ref) => {
          const fullChar = charactersById.get(ref.character.id);
          const portraits = (fullChar?.images ?? []).filter(
            (i) => i.kind === "portrait"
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
              className="flex items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 text-xs"
            >
              {ref.portraitImage?.assetUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    onPreviewImage({
                      url: ref.portraitImage!.assetUrl!,
                      title: `${ref.character.name} · ${ref.portraitImage!.label || "定妆照"}`,
                      subtitle:
                        ref.portraitImageIndex !== null
                          ? `图 ${ref.portraitImageIndex} · 人物定妆照`
                          : "人物定妆照",
                    })
                  }
                  title="点击放大查看定妆照"
                  className="group relative size-16 shrink-0 overflow-hidden rounded-md border bg-muted transition hover:border-primary/60"
                >
                  <img
                    src={ref.portraitImage.assetUrl}
                    alt={`${ref.character.name} 定妆照`}
                    className="size-full object-cover"
                  />
                  {ref.portraitImageIndex !== null && (
                    <span className="absolute left-1 top-1 rounded bg-black/75 px-1 text-[10px] font-semibold leading-tight text-white">
                      图{ref.portraitImageIndex}
                    </span>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white opacity-0 transition group-hover:opacity-100">
                    <ZoomIn className="size-4" />
                  </span>
                </button>
              ) : (
                <div className="flex size-16 shrink-0 items-center justify-center rounded-md border border-dashed bg-muted/50 text-[10px] text-muted-foreground">
                  无定妆
                </div>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="max-w-[140px] truncate font-medium">
                  {ref.character.name}
                </div>

                {portraits.length > 0 ? (
                  <select
                    value={epStyling?.portraitImageId ?? ""}
                    onChange={(e) =>
                      onSelectStyling(ref.character.id, {
                        portraitImageId: e.target.value || null,
                      })
                    }
                    className="h-6 max-w-[150px] rounded border bg-background px-1.5 text-[11px] text-muted-foreground"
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
                ) : (
                  <div className="text-[10px] text-muted-foreground">
                    暂无定妆照（按文字）
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {overrideSlots.map((slot) => (
          <div
            key={`${slot.characterId}::${slot.image.id}`}
            className="flex items-center gap-2.5 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-2.5 py-2 text-xs"
          >
            {slot.image.assetUrl ? (
              <button
                type="button"
                onClick={() =>
                  onPreviewImage({
                    url: slot.image.assetUrl!,
                    title: `${slot.characterName} · ${slot.roleLabel}`,
                    subtitle: `图 ${slot.imageIndex} · 单镜定妆`,
                  })
                }
                title="点击放大查看单镜定妆照"
                className="group relative size-16 shrink-0 overflow-hidden rounded-md border bg-muted transition hover:border-primary"
              >
                <img
                  src={slot.image.assetUrl}
                  alt={slot.roleLabel}
                  className="size-full object-cover"
                />
                <span className="absolute left-1 top-1 rounded bg-primary/90 px-1 text-[10px] font-semibold leading-tight text-primary-foreground">
                  图{slot.imageIndex}
                </span>
                <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white opacity-0 transition group-hover:opacity-100">
                  <ZoomIn className="size-4" />
                </span>
              </button>
            ) : (
              <div className="flex size-16 shrink-0 items-center justify-center rounded-md border border-dashed bg-muted/50 text-[10px] text-muted-foreground">
                图{slot.imageIndex}
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1 text-xs font-medium">
                <Sparkles className="size-3 text-primary" />
                <span className="max-w-[120px] truncate">
                  {slot.characterName}
                </span>
              </div>
              <div className="text-[10px] text-muted-foreground">
                单镜定妆 · {slot.roleLabel}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
