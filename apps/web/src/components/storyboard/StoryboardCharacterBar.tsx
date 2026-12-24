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
  ChevronDown,
  ChevronRight,
  Files,
  Image as ImageIcon,
  Loader2,
  Users,
  ZoomIn,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useHorizontalWheel } from "@/hooks/useHorizontalWheel";
import { usePersistedBool } from "@/hooks/usePersistedBool";

const INHERIT_PORTRAIT_VALUE = "__inherit__";

export interface StoryboardPreviewImage {
  url: string;
  title: string;
  subtitle?: string;
}

interface StoryboardCharacterBarProps {
  refs: StoryboardCharacterRef[];
  allSlots: StoryboardCharacterImageSlot[];
  totalRefImageCount?: number;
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
  totalRefImageCount,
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
  const scrollRef = useHorizontalWheel<HTMLDivElement>();
  const [collapsed, setCollapsed] = usePersistedBool(
    "storyloom:storyboardCastCollapsed",
    false
  );
  const imageCount =
    totalRefImageCount ?? allSlots.filter((s) => !s.isShotOverride).length;
  if (refs.length === 0 && imageCount === 0) return null;
  const castByCharId = new Map(
    (projectCast ?? []).map((m) => [m.characterId, m])
  );

  return (
    <div className="min-w-0 flex-1 basis-0 space-y-2 bg-muted/25 px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            title={collapsed ? "展开出场人物" : "收起出场人物"}
            className="flex items-center gap-1 font-medium hover:text-foreground"
          >
            {collapsed ? (
              <ChevronRight className="size-3.5 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-3.5 text-muted-foreground" />
            )}
            <Users className="size-3.5 text-muted-foreground" />
            出场人物参考图（定妆照）
          </button>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
            共 {imageCount} 张图
          </Badge>
          <span className={collapsed ? "hidden" : "text-[11px] text-muted-foreground"}>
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
              ? "已复制参考合图"
              : "一键复制参考合图"}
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

      <div
        ref={scrollRef}
        className={collapsed ? "hidden" : "flex gap-2.5 overflow-x-auto pb-1"}
      >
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
              className="flex shrink-0 items-center gap-3 rounded-lg border bg-background p-2 pr-3 text-xs"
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
                  className="group relative aspect-video w-40 shrink-0 overflow-hidden rounded-md border bg-muted transition hover:border-primary/60"
                >
                  <img
                    src={ref.portraitImage.assetUrl}
                    alt={`${ref.character.name} 定妆照`}
                    className="size-full object-contain"
                  />
                  {ref.portraitImageIndex !== null && (
                    <span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold leading-tight text-white">
                      图{ref.portraitImageIndex}
                    </span>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white opacity-0 transition group-hover:opacity-100">
                    <ZoomIn className="size-5" />
                  </span>
                </button>
              ) : (
                <div className="flex aspect-video w-40 shrink-0 items-center justify-center rounded-md border border-dashed bg-muted/50 text-[11px] text-muted-foreground">
                  无定妆
                </div>
              )}

              <div className="min-w-0 space-y-2">
                <div className="max-w-[168px] truncate text-sm font-medium">
                  {ref.character.name}
                </div>

                {portraits.length > 0 ? (() => {
                  const defaultLabel = `定妆：${inheritLabel}${
                    inherited?.portraitImage?.label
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
                      value={epStyling?.portraitImageId ?? INHERIT_PORTRAIT_VALUE}
                      onValueChange={(value) =>
                        onSelectStyling(ref.character.id, {
                          portraitImageId:
                            !value || value === INHERIT_PORTRAIT_VALUE
                              ? null
                              : value,
                        })
                      }
                    >
                      <SelectTrigger
                        size="sm"
                        title="切换本集定妆照"
                        className="h-7 max-w-[176px] bg-background px-2 text-xs text-muted-foreground"
                      >
                        <SelectValue>{selectedLabel}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem
                          value={INHERIT_PORTRAIT_VALUE}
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
                  <div className="text-[11px] text-muted-foreground">
                    暂无定妆照（按文字）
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
