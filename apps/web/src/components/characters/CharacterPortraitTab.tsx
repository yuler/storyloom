import {
  resolveCharacterPortraitPresetIds,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import { CharacterImageDropzone } from "./CharacterImageDropzone";
import { CharacterPortraitPromptPicker } from "./CharacterPortraitPromptPicker";

interface CharacterPortraitTabProps {
  character: Character;
  images: CharacterImage[];
  onSaveItems: (
    items: Array<{ key: string; label: string; prompt: string }>
  ) => Promise<void>;
  onUploadFiles: (files: File[]) => Promise<string[]>;
  onRemoveImagesSilent: (imageIds: string[]) => Promise<void>;
  onRenameImage: (imageId: string, label: string) => void;
  onSetDefaultImage: (imageId: string) => void;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

export function CharacterPortraitTab({
  character,
  images,
  onSaveItems,
  onUploadFiles,
  onRemoveImagesSilent,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterPortraitTabProps) {
  const selectedIds = resolveCharacterPortraitPresetIds(character);

  return (
    <section className="rounded-xl border bg-card p-5 transition-colors focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
      <CharacterImageDropzone
        title="人物定妆照"
        description="上传角色全身定妆照 / 设定图（可多张），可设一张为画布与分镜的默认参考图。"
        images={images}
        allowDefault
        onUploadFiles={onUploadFiles}
        onRemoveImagesSilent={onRemoveImagesSilent}
        onRenameImage={onRenameImage}
        onSetDefaultImage={onSetDefaultImage}
        onDeleteImage={onDeleteImage}
        onPreviewImage={onPreviewImage}
      />

      <div className="mt-8">
        <CharacterPortraitPromptPicker
          resetKey={character.id}
          selectedIds={selectedIds}
          onSave={onSaveItems}
        />
      </div>
    </section>
  );
}
