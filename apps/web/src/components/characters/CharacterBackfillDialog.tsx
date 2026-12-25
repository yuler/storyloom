import { useRef, useState } from "react";
import {
  MAX_REAL_IMAGES,
  type Character,
  type CharacterImage,
  type CharacterImageKind,
} from "@storyloom/shared";
import {
  Camera,
  ClipboardPaste,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  UserCircle2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { imageFitClass } from "@/lib/characterImageAspect";
import {
  extractClipboardImages,
  readClipboardImageFiles,
} from "./CharacterImageDropzone";

interface CharacterBackfillDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  character: Character;
  onUploadFiles: (kind: CharacterImageKind, files: File[]) => Promise<void>;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

interface BackfillSlotProps {
  title: string;
  hint: string;
  icon: React.ReactNode;
  images: CharacterImage[];
  multiple: boolean;
  maxCount?: number;
  onUploadFiles: (files: File[]) => Promise<void>;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

function BackfillSlot({
  title,
  hint,
  icon,
  images,
  multiple,
  maxCount,
  onUploadFiles,
  onDeleteImage,
  onPreviewImage,
}: BackfillSlotProps) {
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const remaining =
    maxCount !== undefined ? Math.max(0, maxCount - images.length) : Infinity;
  const atLimit = remaining === 0;

  const handleFiles = async (raw: FileList | File[] | null | undefined) => {
    if (!raw || raw.length === 0 || busy) return;
    if (atLimit) {
      setError(`最多 ${maxCount} 张，请先删除旧图后再上传`);
      return;
    }
    const files = Array.from(raw).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) {
      setError("请选择或粘贴图片文件");
      return;
    }
    const limit = multiple ? remaining : 1;
    const chosen = Number.isFinite(limit) ? files.slice(0, limit) : files;
    setError(null);
    setBusy(true);
    try {
      await onUploadFiles(chosen);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败，请重试");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handlePasteButton = async () => {
    if (busy) return;
    setError(null);
    try {
      const files = await readClipboardImageFiles();
      if (files.length === 0) {
        setError("剪贴板里没有图片");
        return;
      }
      await handleFiles(files);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "读取剪贴板失败，请点击该区域后按 Ctrl+V"
      );
    }
  };

  return (
    <div
      tabIndex={0}
      onPaste={(e) => {
        const files = extractClipboardImages(e.clipboardData);
        if (files.length === 0) return;
        e.preventDefault();
        void handleFiles(files);
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
      className={`space-y-2.5 rounded-xl border p-3.5 transition-colors outline-none focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/40 ${
        dragging ? "border-primary bg-primary/5" : "bg-muted/20"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-xs font-semibold">{title}</span>
          <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">
            {maxCount !== undefined
              ? `${images.length}/${maxCount} 张`
              : `${images.length} 张`}
          </Badge>
          <span className="text-[11px] text-muted-foreground">{hint}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple={multiple}
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy || atLimit}
            onClick={() => void handlePasteButton()}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            {busy ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <ClipboardPaste className="size-3" />
            )}
            粘贴
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy || atLimit}
            onClick={() => fileRef.current?.click()}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            <Upload className="size-3" />
            上传
          </Button>
        </div>
      </div>

      {images.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {images.map((img) => (
            <div
              key={img.id}
              className={`group relative overflow-hidden rounded-lg border bg-muted ${
                img.kind === "portrait" ? "h-16 aspect-video" : "size-16"
              }`}
            >
              <button
                type="button"
                onClick={() => onPreviewImage(img)}
                className="block size-full"
                title={img.label}
              >
                {img.assetUrl && (
                  <img
                    src={img.assetUrl}
                    alt={img.label}
                    className={`size-full ${imageFitClass(img)}`}
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => onDeleteImage(img.id)}
                title="删除"
                className="absolute right-0.5 top-0.5 rounded bg-black/65 p-0.5 text-white opacity-0 transition-opacity hover:bg-destructive group-hover:opacity-100"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed py-3 text-center text-[11px] text-muted-foreground">
          点击「粘贴」/ 拖入图片 / 点击此区域后按 Ctrl+V 回填
        </div>
      )}

      {error && (
        <p className="rounded-md bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function CharacterBackfillDialog({
  open,
  onOpenChange,
  character,
  onUploadFiles,
  onDeleteImage,
  onPreviewImage,
}: CharacterBackfillDialogProps) {
  const realImages = character.images.filter((i) => i.kind === "real");
  const avatarImages = character.images.filter((i) => i.kind === "avatar");
  const portraitImages = character.images.filter((i) => i.kind === "portrait");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-sm">
            回填生成图片 · {character.name}
          </DialogTitle>
          <DialogDescription className="text-xs">
            在 Gemini 生成图片后，直接复制图片并点击下方对应槽位的「粘贴」或拖拽上传，即可一键回填。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <BackfillSlot
            title="真实照片"
            hint={`最多 ${MAX_REAL_IMAGES} 张，支持多张同时粘贴或拖入`}
            icon={<Camera className="size-4 text-primary" />}
            images={realImages}
            multiple
            maxCount={MAX_REAL_IMAGES}
            onUploadFiles={(files) => onUploadFiles("real", files)}
            onDeleteImage={onDeleteImage}
            onPreviewImage={onPreviewImage}
          />

          <BackfillSlot
            title="Q 版头像"
            hint="1 张（新上传将替换旧头像）"
            icon={<UserCircle2 className="size-4 text-primary" />}
            images={avatarImages}
            multiple={false}
            onUploadFiles={(files) => onUploadFiles("avatar", files)}
            onDeleteImage={onDeleteImage}
            onPreviewImage={onPreviewImage}
          />

          <BackfillSlot
            title="人物定妆照"
            hint="支持多张同时粘贴或拖入"
            icon={<ImageIcon className="size-4 text-primary" />}
            images={portraitImages}
            multiple
            onUploadFiles={(files) => onUploadFiles("portrait", files)}
            onDeleteImage={onDeleteImage}
            onPreviewImage={onPreviewImage}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
