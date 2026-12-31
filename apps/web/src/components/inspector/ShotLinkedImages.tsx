import { useEffect, useMemo, useState } from "react";
import {
  describeAspectRatio,
  formatFrameAnchorLabel,
  MAX_SHOT_REF_IMAGES,
  type Character,
  type ShotMode,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { ExternalLink, Image as ImageIcon, Maximize2, User } from "lucide-react";
import {
  ImageLightboxDialog,
  type LightboxImageItem,
} from "@/components/shared/ImageLightboxDialog";
import {
  ImageStackDeck,
  type StackDeckItem,
} from "@/components/shared/ImageStackDeck";
import { Button } from "@/components/ui/button";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { listShotLinkedImages, type ShotLinkedImage } from "@/lib/shotImages";
import type { StoryFlowNode } from "@/types/canvas";

interface ShotLinkedImagesProps {
  shotNodeId: string;
  shotMode: ShotMode;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  characterRefsContext?: ResolveNodeImagesContext;
  targetAspect?: { width: number; height: number };
  highlightedNodeId: string | null;
  onHighlightNode: (nodeId: string) => void;
  /** When true (e.g. Review view), clicking a thumbnail opens lightbox preview directly and corner action jumps to Canvas. */
  preferPreviewOnClick?: boolean;
  /** "rail" stacks keyframes vertically for narrow side columns next to the video monitor. */
  layout?: "grid" | "rail";
  /** Restrict which group is rendered (defaults to "all"). */
  section?: "all" | "frames" | "characterRefs";
}

interface LightboxState {
  group: "frames" | "characterRefs";
  index: number;
}

interface CharacterRefDeckItem extends StackDeckItem {
  img: ShotLinkedImage;
}

export function ShotLinkedImages({
  shotNodeId,
  shotMode,
  nodes,
  edges,
  charactersById,
  characterRefsContext,
  targetAspect,
  highlightedNodeId,
  onHighlightNode,
  preferPreviewOnClick = false,
  layout = "grid",
  section = "all",
}: ShotLinkedImagesProps) {
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [refActiveIndex, setRefActiveIndex] = useState(0);

  const images = useMemo(
    () =>
      listShotLinkedImages(
        shotNodeId,
        nodes,
        edges,
        charactersById,
        characterRefsContext
      ),
    [shotNodeId, nodes, edges, charactersById, characterRefsContext]
  );
  const showFrames = section === "all" || section === "frames";
  const showCharacterRefs = section === "all" || section === "characterRefs";
  const frames = useMemo(
    () =>
      showFrames ? images.filter((img) => img.role === "firstFrame") : [],
    [showFrames, images]
  );
  const characterRefs = useMemo(
    () =>
      showCharacterRefs
        ? images.filter((img) => img.role === "characterRef")
        : [],
    [showCharacterRefs, images]
  );

  useEffect(() => {
    setRefActiveIndex(0);
    setLightbox(null);
  }, [shotNodeId]);

  useEffect(() => {
    if (characterRefs.length > 0 && refActiveIndex >= characterRefs.length) {
      setRefActiveIndex(characterRefs.length - 1);
    }
  }, [characterRefs.length, refActiveIndex]);

  const frameLightboxItems = useMemo<LightboxImageItem[]>(
    () =>
      frames
        .map((img, idx) => ({ img, idx }))
        .filter(({ img }) => Boolean(img.assetUrl))
        .map(({ img, idx }) => {
          const roleLabel = img.frameRole
            ? formatFrameAnchorLabel(img.frameRole, img.framePosition)
            : "首帧";
          return {
            key: `${img.nodeId}-${img.edgeId ?? "frame"}-${idx}`,
            url: img.assetUrl!,
            title: img.label,
            badge: roleLabel,
            thumbLabel: roleLabel,
          };
        }),
    [frames]
  );

  const refDeckItems = useMemo<CharacterRefDeckItem[]>(() => {
    const labelCounts = new Map<string, number>();
    characterRefs.forEach((img) => {
      const base = img.label.split(/[·/]/)[0]?.trim() || img.label;
      labelCounts.set(base, (labelCounts.get(base) ?? 0) + 1);
    });
    const seen = new Map<string, number>();
    return characterRefs.map((img, idx) => {
      const base = img.label.split(/[·/]/)[0]?.trim() || img.label;
      const seq = (seen.get(base) ?? 0) + 1;
      seen.set(base, seq);
      const pillLabel =
        (labelCounts.get(base) ?? 0) > 1 ? `${base} ${seq}` : base;
      return {
        key: `${img.nodeId}-ref-${idx}`,
        pillLabel,
        title: img.label,
        url: img.assetUrl,
        empty: !img.assetUrl,
        img,
      };
    });
  }, [characterRefs]);

  const refLightboxItems = useMemo<LightboxImageItem[]>(
    () =>
      refDeckItems
        .filter((item) => Boolean(item.img.assetUrl))
        .map((item) => ({
          key: item.key,
          url: item.img.assetUrl!,
          title: item.img.label,
          badge: "角色参考",
          thumbLabel: item.pillLabel,
        })),
    [refDeckItems]
  );

  const overRefLimit =
    shotMode === "ref2va" && characterRefs.length > MAX_SHOT_REF_IMAGES;
  const targetInfo = targetAspect
    ? describeAspectRatio(targetAspect.width, targetAspect.height)
    : null;
  const isPortrait = targetInfo?.orientation === "portrait";

  const openFramePreview = (key: string) => {
    const idx = frameLightboxItems.findIndex((item) => item.key === key);
    if (idx >= 0) setLightbox({ group: "frames", index: idx });
  };

  const openRefPreview = (key: string) => {
    const idx = refLightboxItems.findIndex((item) => item.key === key);
    if (idx >= 0) setLightbox({ group: "characterRefs", index: idx });
  };

  const renderCharacterRefCard = (item: CharacterRefDeckItem, rail: boolean) => {
    const { img } = item;
    const active = highlightedNodeId === img.nodeId;
    return (
      <div
        key={item.key}
        className={`group relative overflow-hidden rounded-lg border bg-card transition-shadow ${
          rail ? "w-full" : ""
        } ${
          active
            ? "border-primary ring-2 ring-primary/30"
            : "border-border hover:border-primary/50"
        }`}
      >
        <button
          type="button"
          title={
            preferPreviewOnClick
              ? `放大预览角色参考图 · ${img.label}`
              : `定位角色节点 · ${img.label}`
          }
          onClick={() => {
            if (preferPreviewOnClick && img.assetUrl) {
              openRefPreview(item.key);
            } else {
              onHighlightNode(img.nodeId);
            }
          }}
          className="block w-full text-left"
        >
          <div
            className={`relative flex w-full items-center justify-center ${
              rail ? "h-48 bg-muted/60" : "aspect-[3/4] max-h-32 bg-muted/70"
            }`}
          >
            {img.assetUrl ? (
              <img
                src={img.assetUrl}
                alt={img.label}
                className="size-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-1 text-muted-foreground">
                <User className="size-4" />
                <span className="text-[10px]">暂无参考图</span>
              </div>
            )}
          </div>
          <div
            className={`truncate text-[10px] text-muted-foreground ${
              rail ? "border-t bg-card/90 px-2 py-1" : "px-1.5 py-1"
            }`}
          >
            {img.label}
          </div>
        </button>
        {rail && preferPreviewOnClick ? (
          <button
            type="button"
            title="去画布定位该角色节点"
            onClick={(e) => {
              e.stopPropagation();
              onHighlightNode(img.nodeId);
            }}
            className="absolute right-1.5 top-1.5 rounded-md bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
          >
            画布
          </button>
        ) : (
          img.assetUrl && (
            <button
              type="button"
              title="放大预览角色参考图"
              aria-label={`放大预览 ${img.label}`}
              onClick={(e) => {
                e.stopPropagation();
                openRefPreview(item.key);
              }}
              className="absolute right-1 top-1 grid size-5 place-items-center rounded bg-background/85 text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
            >
              <Maximize2 className="size-3" />
            </button>
          )
        )}
      </div>
    );
  };

  if (frames.length === 0 && characterRefs.length === 0) {
    if (section === "characterRefs") {
      if (layout === "rail") {
        return (
          <p className="py-4 text-center text-[11px] text-muted-foreground">
            暂无角色参考
          </p>
        );
      }
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">角色参考图</span>
            <span className="text-[11px] text-muted-foreground">未关联</span>
          </div>
          <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
            当前分镜未连接角色参考图。
          </p>
        </div>
      );
    }
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium">关联图片</span>
          <span className="text-[11px] text-muted-foreground">未连接</span>
        </div>
        <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
          把图片节点或角色节点连到此分镜后，这里会只读展示首帧 / 中间帧 / 尾帧与角色参考图。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {frames.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">关键帧</span>
            <span className="text-[11px] text-muted-foreground">
              {frames.length} 张 · 只读
            </span>
          </div>
          <div
            className={
              layout === "rail"
                ? "grid grid-cols-1 gap-2"
                : isPortrait
                  ? "flex flex-wrap items-start gap-2"
                  : frames.length >= 3
                    ? "grid grid-cols-3 gap-2"
                    : "grid grid-cols-2 gap-2"
            }
          >
            {frames.map((img, idx) => {
              const frameKey = `${img.nodeId}-${img.edgeId ?? "frame"}-${idx}`;
              const active = highlightedNodeId === img.nodeId;
              const roleLabel = img.frameRole
                ? formatFrameAnchorLabel(img.frameRole, img.framePosition)
                : "首帧";
              return (
                <div
                  key={frameKey}
                  className={`group relative overflow-hidden rounded-lg border bg-card transition-shadow ${
                    isPortrait
                      ? layout === "rail"
                        ? "mx-auto w-fit max-w-full"
                        : "w-fit max-w-full"
                      : "w-full"
                  } ${
                    active
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <button
                    type="button"
                    title={
                      preferPreviewOnClick
                        ? `放大预览 · ${roleLabel} · ${img.label}`
                        : `定位画布节点 · ${roleLabel} · ${img.label}`
                    }
                    onClick={() => {
                      if (preferPreviewOnClick && img.assetUrl) {
                        openFramePreview(frameKey);
                      } else {
                        onHighlightNode(img.nodeId);
                      }
                    }}
                    className="block w-full text-left"
                  >
                    <div
                      style={
                        targetInfo
                          ? {
                              aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
                            }
                          : undefined
                      }
                      className={`relative flex items-center justify-center bg-muted ${
                        isPortrait
                          ? "h-44 max-w-full"
                          : targetInfo
                            ? "w-full"
                            : "aspect-video w-full"
                      }`}
                    >
                      {img.assetUrl ? (
                        <img
                          src={img.assetUrl}
                          alt={`${roleLabel} · ${img.label}`}
                          className="size-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-1 text-muted-foreground">
                          <ImageIcon className="size-4" />
                          <span className="text-[10px]">待上传</span>
                        </div>
                      )}
                      <span className="absolute left-1.5 top-1.5 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-xs">
                        {roleLabel}
                      </span>
                    </div>
                    <div className="w-0 min-w-full truncate px-2 py-1.5 text-[11px] text-muted-foreground">
                      {img.label}
                    </div>
                  </button>
                  {preferPreviewOnClick ? (
                    <button
                      type="button"
                      title="去画布定位该图片节点"
                      onClick={(e) => {
                        e.stopPropagation();
                        onHighlightNode(img.nodeId);
                      }}
                      className="absolute right-1.5 top-1.5 rounded-md bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      画布
                    </button>
                  ) : (
                    img.assetUrl && (
                      <button
                        type="button"
                        title="放大预览原图"
                        aria-label={`放大预览${roleLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openFramePreview(frameKey);
                        }}
                        className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-background/85 text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <Maximize2 className="size-3" />
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {characterRefs.length > 0 && layout === "rail" ? (
        <div className="flex flex-col items-center gap-1.5">
          <ImageStackDeck
            items={refDeckItems}
            activeIndex={refActiveIndex}
            onActiveIndexChange={setRefActiveIndex}
            onOpenLightbox={(idx) => {
              const target = refDeckItems[idx];
              if (!target) return;
              if (target.img.assetUrl) {
                openRefPreview(target.key);
              } else {
                onHighlightNode(target.img.nodeId);
              }
            }}
            label={
              shotMode === "ref2va"
                ? `角色参考 (${characterRefs.length}/${MAX_SHOT_REF_IMAGES})`
                : "角色参考"
            }
            cardClassName="h-52 w-36"
            emptyText="暂无参考图"
          />
          {overRefLimit && (
            <p className="max-w-[180px] text-center text-[10px] text-destructive">
              超出 ref2va 上限（最多 {MAX_SHOT_REF_IMAGES} 张）
            </p>
          )}
        </div>
      ) : characterRefs.length > 0 ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">角色参考图</span>
            <span
              className={`text-[11px] ${
                overRefLimit ? "font-medium text-destructive" : "text-muted-foreground"
              }`}
            >
              {shotMode === "ref2va"
                ? `${characterRefs.length}/${MAX_SHOT_REF_IMAGES} 张`
                : `${characterRefs.length} 张 · 仅造型/音色参考`}
            </span>
          </div>
          {overRefLimit && (
            <p className="text-[11px] text-destructive">
              超出 ref2va 上限（最多 {MAX_SHOT_REF_IMAGES} 张），请在角色节点里减少勾选。
            </p>
          )}
          <div className="grid grid-cols-3 gap-2">
            {refDeckItems.map((item) => renderCharacterRefCard(item, false))}
          </div>
        </div>
      ) : null}

      <ImageLightboxDialog
        items={
          lightbox?.group === "frames" ? frameLightboxItems : refLightboxItems
        }
        index={lightbox?.index ?? null}
        onIndexChange={(nextIndex) =>
          setLightbox((prev) =>
            nextIndex === null || !prev ? null : { ...prev, index: nextIndex }
          )
        }
        renderActions={
          preferPreviewOnClick
            ? (item) => {
                const match =
                  lightbox?.group === "frames"
                    ? frames.find(
                        (f, i) => `${f.nodeId}-${f.edgeId ?? "frame"}-${i}` === item.key
                      )
                    : refDeckItems.find((r) => r.key === item.key)?.img;
                if (!match) return null;
                return (
                  <div className="ml-auto">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                      onClick={() => {
                        setLightbox(null);
                        onHighlightNode(match.nodeId);
                      }}
                    >
                      <ExternalLink className="size-3" />
                      画布定位
                    </Button>
                  </div>
                );
              }
            : undefined
        }
      />
    </div>
  );
}
