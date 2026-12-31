import { useEffect, useRef, useState } from "react";
import {
  getCharacterAvatarImage,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import { ClipboardPaste, Trash2, Upload, ZoomIn } from "lucide-react";
import {
  showPasteEmptyToast,
  showPasteErrorToast,
  showPasteUndoToast,
} from "@/lib/pasteWithUndo";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Button } from "@/components/ui/button";
import {
  extractClipboardImages,
  readClipboardImageFiles,
} from "./CharacterImageDropzone";

interface CharacterAvatarSlotProps {
  character: Character;
  onUploadAvatar: (characterId: string, file: File) => Promise<Character>;
  onRestoreAvatar: (
    characterId: string,
    prev: { assetId: string; label?: string }
  ) => Promise<void>;
  onRemoveAvatarSilent: (characterId: string, imageId: string) => Promise<void>;
  onDeleteAvatar: (characterId: string, imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

export function CharacterAvatarSlot({
  character,
  onUploadAvatar,
  onRestoreAvatar,
  onRemoveAvatarSilent,
  onDeleteAvatar,
  onPreviewImage,
}: CharacterAvatarSlotProps) {
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarDragging, setAvatarDragging] = useState(false);
  const [avatarFocused, setAvatarFocused] = useState(false);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const avatarBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarError(null);
    setAvatarFocused(false);
  }, [
    character.id,
    character.name,
    character.summary,
    character.description,
    character.voiceProfile,
  ]);

  const uploadAvatarFile = async (
    files: FileList | File[] | null | undefined,
    options?: { isPaste?: boolean }
  ) => {
    if (!files || files.length === 0 || avatarBusy) return;
    const imgFile = Array.from(files).find((f) => f.type.startsWith("image/"));
    if (!imgFile) {
      if (options?.isPaste) {
        showPasteEmptyToast("image");
      } else {
        setAvatarError("请选择或粘贴图片文件");
      }
      return;
    }
    const prevAvatar = getCharacterAvatarImage(character);
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const updated = await onUploadAvatar(character.id, imgFile);
      if (options?.isPaste) {
        const newAvatar = getCharacterAvatarImage(updated);
        showPasteUndoToast({
          key: `avatar:${character.id}`,
          kind: "image",
          undo: async () => {
            if (prevAvatar) {
              await onRestoreAvatar(character.id, {
                assetId: prevAvatar.assetId,
                label: prevAvatar.label,
              });
            } else if (newAvatar) {
              await onRemoveAvatarSilent(character.id, newAvatar.id);
            }
          },
        });
      }
    } catch (err) {
      if (options?.isPaste) {
        showPasteErrorToast(err, "粘贴图片失败");
      } else {
        setAvatarError(err instanceof Error ? err.message : "头像上传失败");
      }
    } finally {
      setAvatarBusy(false);
      if (avatarFileRef.current) avatarFileRef.current.value = "";
    }
  };

  const handlePasteAvatarButton = async () => {
    setAvatarError(null);
    try {
      const files = await readClipboardImageFiles();
      if (files.length === 0) {
        showPasteEmptyToast("image");
        return;
      }
      await uploadAvatarFile(files, { isPaste: true });
    } catch (err) {
      showPasteErrorToast(err, "粘贴图片失败");
    }
  };

  const handleAvatarPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (avatarBusy) return;
    const directFiles = extractClipboardImages(e.clipboardData);
    if (directFiles.length > 0) {
      e.preventDefault();
      void uploadAvatarFile(directFiles, { isPaste: true });
      return;
    }

    const types = Array.from(e.clipboardData.types);
    const hasPlainText =
      !types.includes("text/uri-list") &&
      e.clipboardData.getData("text/plain").trim().length > 0;
    if (hasPlainText) return;

    e.preventDefault();
    void (async () => {
      try {
        const files = await readClipboardImageFiles();
        if (files.length === 0) return;
        await uploadAvatarFile(files, { isPaste: true });
      } catch {
        // Silent on Ctrl+V when clipboard has no image
      }
    })();
  };

  const dedicatedAvatar = character.images.find((i) => i.kind === "avatar");
  const displayAvatar = getCharacterAvatarImage(character);

  return (
    <div className="flex w-40 shrink-0 flex-col gap-2">
      <div
        ref={avatarBoxRef}
        tabIndex={0}
        aria-label="头像，聚焦后可粘贴图片上传"
        title="点击聚焦后可粘贴图片上传头像"
        onClick={() => avatarBoxRef.current?.focus()}
        onFocus={() => setAvatarFocused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setAvatarFocused(false);
          }
        }}
        onPaste={handleAvatarPaste}
        onDragEnter={(e) => {
          e.preventDefault();
          setAvatarDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          if (!avatarDragging) setAvatarDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setAvatarDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setAvatarDragging(false);
          void uploadAvatarFile(e.dataTransfer.files);
        }}
        className={`group relative aspect-square w-full cursor-pointer rounded-xl outline outline-2 outline-offset-2 transition-[outline-color,box-shadow] ${
          avatarFocused || avatarDragging
            ? "outline-primary ring-2 ring-primary/30"
            : "outline-transparent"
        }`}
      >
        <div
          className={`relative size-full overflow-hidden rounded-xl border bg-muted ${
            avatarDragging ? "border-primary" : ""
          }`}
        >
          {displayAvatar?.assetUrl ? (
            <div className="size-full transition-transform duration-200 group-hover:scale-105">
              <CharacterAvatar image={displayAvatar} alt={character.name} />
            </div>
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground">
              <span className="text-3xl font-semibold text-muted-foreground/50">
                {character.name.slice(0, 1)}
              </span>
              <span className="text-[11px]">点击后粘贴头像</span>
            </div>
          )}

          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
            {dedicatedAvatar
              ? "Q 版头像"
              : displayAvatar
                ? "取自定妆照"
                : "暂无头像"}
          </span>

          {displayAvatar?.assetUrl && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPreviewImage(displayAvatar);
              }}
              title="查看大图"
              className="absolute bottom-1.5 right-1.5 z-10 rounded bg-black/65 p-1 text-white opacity-0 transition-opacity hover:bg-black/80 group-hover:opacity-100"
            >
              <ZoomIn className="size-3" />
            </button>
          )}

          {dedicatedAvatar && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteAvatar(character.id, dedicatedAvatar.id);
              }}
              title="移除 Q 版头像"
              className="absolute right-1.5 top-1.5 z-10 rounded bg-black/65 p-1 text-white opacity-0 transition-opacity hover:bg-destructive group-hover:opacity-100"
            >
              <Trash2 className="size-3" />
            </button>
          )}
        </div>
      </div>

      <input
        ref={avatarFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void uploadAvatarFile(e.target.files)}
      />

      <div className="grid grid-cols-2 gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={avatarBusy}
          onClick={() => avatarFileRef.current?.click()}
          className="h-7 gap-1 text-[11px]"
        >
          <Upload className="size-3" />
          {avatarBusy ? "上传中" : dedicatedAvatar ? "替换" : "上传"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={avatarBusy}
          onClick={() => void handlePasteAvatarButton()}
          className="h-7 gap-1 text-[11px]"
        >
          <ClipboardPaste className="size-3" />
          粘贴
        </Button>
      </div>

      {avatarError && (
        <p className="text-[11px] text-destructive">{avatarError}</p>
      )}
    </div>
  );
}
