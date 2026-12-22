import {
  PORTRAIT_PROMPT_PRESETS,
  resolveCharacterPortraitPrompts,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import { CharacterImageDropzone } from "./CharacterImageDropzone";
import { CharacterMultiPromptList } from "./CharacterMultiPromptList";

interface CharacterPortraitTabProps {
  character: Character;
  images: CharacterImage[];
  deepseekConfigured: boolean;
  onGenerateItem: (item: {
    key: string;
    label: string;
    prompt: string;
  }) => Promise<void>;
  onSaveItems: (
    items: Array<{ key: string; label: string; prompt: string }>
  ) => Promise<void>;
  onUploadFiles: (files: File[]) => Promise<void>;
  onRenameImage: (imageId: string, label: string) => void;
  onSetDefaultImage: (imageId: string) => void;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

export function CharacterPortraitTab({
  character,
  images,
  deepseekConfigured,
  onGenerateItem,
  onSaveItems,
  onUploadFiles,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterPortraitTabProps) {
  const promptItems = resolveCharacterPortraitPrompts(character);

  return (
    <section className="rounded-xl border bg-card p-5 transition-colors focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
      <CharacterImageDropzone
        title="人物定妆照"
        description="上传角色全身定妆照 / 设定图（可多张），可设一张为画布与分镜的默认参考图。"
        images={images}
        allowDefault
        onUploadFiles={onUploadFiles}
        onRenameImage={onRenameImage}
        onSetDefaultImage={onSetDefaultImage}
        onDeleteImage={onDeleteImage}
        onPreviewImage={onPreviewImage}
      />

      <div className="mt-8">
        <CharacterMultiPromptList
          title="定妆照 Prompt"
          itemLabelPrefix="定妆照"
          keyPrefix="portrait"
          resetKey={character.id}
          items={promptItems}
          presets={PORTRAIT_PROMPT_PRESETS}
          placeholder="选择上方预设风格或输入自定义定妆照要求，可点右下角骰子随机或魔术棒 AI 优化..."
          helperText="默认提供 2 个风格的定妆照 Prompt，可在底部工具栏一键复制所有 Prompt 批量生成。"
          deepseekConfigured={deepseekConfigured}
          onSaveItems={onSaveItems}
          onGenerateItem={onGenerateItem}
        />
      </div>
    </section>
  );
}
