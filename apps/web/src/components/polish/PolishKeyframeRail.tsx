import { useEffect, useMemo, useRef, useState } from "react";
import {
  clampMiddleFramePosition,
  describeAspectRatio,
  formatFrameAnchorLabel,
  type Character,
  type FrameAnchorRole,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import {
  ClipboardPaste,
  Eraser,
  ExternalLink,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import {
  ImageLightboxDialog,
  type LightboxImageItem,
} from "@/components/shared/ImageLightboxDialog";
import {
  ImageStackDeck,
  type StackDeckItem,
} from "@/components/shared/ImageStackDeck";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import {
  isMediaFile,
  uploadMediaFromClipboardButton,
} from "@/lib/mediaClipboard";
import {
  showPasteButtonError,
  showPasteErrorToast,
  showPasteUndoToast,
} from "@/lib/pasteWithUndo";
import { listShotLinkedImages, type ShotLinkedImage } from "@/lib/shotImages";
import type { StoryFlowNode } from "@/types/canvas";

interface PolishKeyframeRailProps {
  shotId: string;
  shotNodeId: string;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  characterRefsContext?: ResolveNodeImagesContext;
  targetAspect: { width: number; height: number };
  onJumpToCanvasNode: (nodeId: string) => void;
  onUpdateImageNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onRemoveKeyframeSlot: (args: {
    shotId: string;
    shotNodeId: string;
    nodeId: string;
    edgeId?: string;
    frameRole: FrameAnchorRole;
    framePosition?: number;
  }) => Promise<void> | void;
}

interface KeyframeDeckItem extends StackDeckItem {
  img: ShotLinkedImage;
  roleLabel: string;
}

function formatKeyframePillLabel(img: ShotLinkedImage): string {
  if (img.frameRole === "middle") {
    return `${clampMiddleFramePosition(img.framePosition, 50)}%`;
  }
  if (img.frameRole === "last") return "尾帧";
  return "首帧";
}

export function PolishKeyframeRail({
  shotId,
  shotNodeId,
  nodes,
  edges,
  charactersById,
  characterRefsContext,
  targetAspect,
  onJumpToCanvasNode,
  onUpdateImageNodeData,
  onRemoveKeyframeSlot,
}: PolishKeyframeRailProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<KeyframeDeckItem | null>(null);
  const { confirm, confirmDialog } = useConfirm();

  const frames = useMemo(
    () =>
      listShotLinkedImages(
        shotNodeId,
        nodes,
        edges,
        charactersById,
        characterRefsContext
      ).filter((img) => img.role === "firstFrame"),
    [shotNodeId, nodes, edges, charactersById, characterRefsContext]
  );

  useEffect(() => {
    setActiveIndex(0);
    setLightboxIndex(null);
  }, [shotId, shotNodeId]);

  useEffect(() => {
    if (frames.length > 0 && activeIndex >= frames.length) {
      setActiveIndex(frames.length - 1);
    }
    if (
      lightboxIndex !== null &&
      frames.length > 0 &&
      lightboxIndex >= frames.length
    ) {
      setLightboxIndex(frames.length - 1);
    }
  }, [frames.length, activeIndex, lightboxIndex]);

  const deckItems = useMemo<KeyframeDeckItem[]>(
    () =>
      frames.map((img, idx) => {
        const roleLabel = img.frameRole
          ? formatFrameAnchorLabel(img.frameRole, img.framePosition)
          : "首帧";
        return {
          key: `${img.nodeId}-${img.edgeId ?? "frame"}-${idx}`,
          pillLabel: formatKeyframePillLabel(img),
          title: `${roleLabel} · ${img.label}`,
          url: img.assetUrl,
          empty: !img.assetUrl,
          img,
          roleLabel,
        };
      }),
    [frames]
  );

  const lightboxItems = useMemo<LightboxImageItem[]>(
    () =>
      deckItems.map((item) => ({
        key: item.key,
        url: item.img.assetUrl,
        title: item.img.label,
        badge: item.roleLabel,
        thumbLabel: item.pillLabel,
      })),
    [deckItems]
  );

  const targetInfo = describeAspectRatio(targetAspect.width, targetAspect.height);
  const isPortrait = targetInfo.orientation === "portrait";

  const applyAsset = (
    img: ShotLinkedImage,
    asset: { id: string; url: string; filename: string }
  ) => {
    onUpdateImageNodeData(img.nodeId, {
      assetId: asset.id,
      assetUrl: asset.url,
      filename: asset.filename,
      label: img.label && img.label !== "关键帧" ? img.label : asset.filename,
    });
  };

  const handleUploadFile = async (
    item: KeyframeDeckItem,
    file: File | undefined
  ) => {
    if (!file || uploading) return;
    if (!isMediaFile(file, "image")) {
      toast.add({ type: "error", title: "请选择、拖入或粘贴图片文件" });
      return;
    }
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      applyAsset(item.img, asset);
      toast.add({ type: "success", title: `已更新${item.roleLabel}` });
    } catch (err) {
      toast.add({
        type: "error",
        title: `上传${item.roleLabel}失败`,
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePasteButton = async (item: KeyframeDeckItem) => {
    if (uploading) return;
    setUploading(true);
    try {
      const asset = await uploadMediaFromClipboardButton("image");
      const prev = {
        assetId: item.img.assetId,
        assetUrl: item.img.assetUrl,
        filename: item.img.filename,
        label: item.img.label,
      };
      applyAsset(item.img, asset);
      showPasteUndoToast({
        key: `node:${item.img.nodeId}`,
        kind: "image",
        undo: () => onUpdateImageNodeData(item.img.nodeId, prev),
      });
    } catch (err) {
      showPasteButtonError(err, "image");
    } finally {
      setUploading(false);
    }
  };

  const handlePasteFile = async (item: KeyframeDeckItem, file: File) => {
    if (uploading) return;
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      const prev = {
        assetId: item.img.assetId,
        assetUrl: item.img.assetUrl,
        filename: item.img.filename,
        label: item.img.label,
      };
      applyAsset(item.img, asset);
      showPasteUndoToast({
        key: `node:${item.img.nodeId}`,
        kind: "image",
        undo: () => onUpdateImageNodeData(item.img.nodeId, prev),
      });
    } catch (err) {
      showPasteErrorToast(err, "粘贴图片失败");
    } finally {
      setUploading(false);
    }
  };

  const handleClearImage = (item: KeyframeDeckItem) => {
    onUpdateImageNodeData(item.img.nodeId, {
      assetId: undefined,
      assetUrl: undefined,
      filename: undefined,
    });
    toast.add({ type: "info", title: `已清空${item.roleLabel}图片` });
  };

  const handleRequestRemoveSlot = async (item: KeyframeDeckItem) => {
    const role = item.img.frameRole;
    if (!role || role === "first") return;
    const ok = await confirm({
      title: `移除${item.roleLabel}？`,
      description: `将断开该分镜的${item.roleLabel}连线并移除此关键帧槽位，重新生成时不再使用该帧。`,
      confirmLabel: "确认移除",
    });
    if (!ok) return;
    await onRemoveKeyframeSlot({
      shotId,
      shotNodeId,
      nodeId: item.img.nodeId,
      edgeId: item.img.edgeId,
      frameRole: role,
      framePosition: item.img.framePosition,
    });
    toast.add({ type: "info", title: `已移除${item.roleLabel}` });
  };

  if (frames.length === 0) {
    return (
      <p className="py-4 text-center text-[11px] text-muted-foreground">
        暂无关键帧
      </p>
    );
  }

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const target = uploadTargetRef.current;
          if (target) void handleUploadFile(target, e.target.files?.[0]);
        }}
      />

      <ImageStackDeck
        items={deckItems}
        activeIndex={activeIndex}
        onActiveIndexChange={setActiveIndex}
        onOpenLightbox={(idx) => setLightboxIndex(idx)}
        label="关键帧"
        cardClassName={isPortrait ? "h-52 w-36" : "w-44"}
        cardStyle={
          isPortrait
            ? undefined
            : { aspectRatio: `${targetInfo.width} / ${targetInfo.height}` }
        }
        emptyText="点击编辑/上传"
      />

      <ImageLightboxDialog
        items={lightboxItems}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        onPasteImage={(file, _item, idx) => {
          const target = deckItems[idx];
          if (target) void handlePasteFile(target, file);
        }}
        renderEmpty={(_item, idx) => {
          const target = deckItems[idx];
          if (!target) return null;
          return (
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                uploadTargetRef.current = target;
                fileInputRef.current?.click();
              }}
              className="flex flex-col items-center gap-2 rounded-lg px-6 py-8 text-muted-foreground transition-colors hover:text-foreground"
            >
              {uploading ? (
                <Loader2 className="size-6 animate-spin text-primary" />
              ) : (
                <ImagePlus className="size-7 opacity-70" />
              )}
              <span className="text-xs">
                {uploading ? "上传中..." : `点击上传${target.roleLabel}，或直接 Ctrl/⌘+V 粘贴`}
              </span>
            </button>
          );
        }}
        renderActions={(_item, idx) => {
          const target = deckItems[idx];
          if (!target) return null;
          const canRemoveSlot =
            target.img.frameRole === "middle" || target.img.frameRole === "last";
          return (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  disabled={uploading}
                  onClick={() => {
                    uploadTargetRef.current = target;
                    fileInputRef.current?.click();
                  }}
                >
                  {uploading ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Upload className="size-3" />
                  )}
                  {target.img.assetUrl ? "替换图片" : "上传图片"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  disabled={uploading}
                  onClick={() => void handlePasteButton(target)}
                >
                  <ClipboardPaste className="size-3" />
                  粘贴
                </Button>
                {target.img.assetUrl && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-amber-600"
                    disabled={uploading}
                    onClick={() => handleClearImage(target)}
                  >
                    <Eraser className="size-3" />
                    清空
                  </Button>
                )}
                {canRemoveSlot && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive"
                    disabled={uploading}
                    onClick={() => void handleRequestRemoveSlot(target)}
                  >
                    <Trash2 className="size-3" />
                    移除槽位
                  </Button>
                )}
              </div>

              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                onClick={() => {
                  setLightboxIndex(null);
                  onJumpToCanvasNode(target.img.nodeId);
                }}
              >
                <ExternalLink className="size-3" />
                画布定位
              </Button>
            </>
          );
        }}
      />

      {confirmDialog}
    </>
  );
}
