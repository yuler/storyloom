import {
  OUTFIT_PROMPT_PRESETS,
  resolveCharacterOutfitPrompts,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import { CharacterImageDropzone } from "./CharacterImageDropzone";
import { CharacterMultiPromptList } from "./CharacterMultiPromptList";

interface CharacterOutfitsTabProps {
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

export function CharacterOutfitsTab({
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
}: CharacterOutfitsTabProps) {
  const promptItems = resolveCharacterOutfitPrompts(character);

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 transition-colors focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
      <CharacterImageDropzone
        title="服装衣橱"
        description="上传角色不同场景的穿搭 / 换装设定图（可多张），可在画布和分镜中直接选用。"
        images={images}
        allowDefault
        onUploadFiles={onUploadFiles}
        onRenameImage={onRenameImage}
        onSetDefaultImage={onSetDefaultImage}
        onDeleteImage={onDeleteImage}
        onPreviewImage={onPreviewImage}
      />

      <CharacterMultiPromptList
        title="服装 Prompt"
        itemLabelPrefix="服装"
        keyPrefix="outfit"
        resetKey={character.id}
        items={promptItems}
        presets={OUTFIT_PROMPT_PRESETS}
        placeholder="选择上方穿搭风格或输入自定义服装要求，可点右下角骰子随机或魔术棒 AI 优化..."
        helperText="默认提供 3 个不同穿搭风格的服装 Prompt，可在底部工具栏一键复制所有 Prompt 批量生成。"
        deepseekConfigured={deepseekConfigured}
        onSaveItems={onSaveItems}
        onGenerateItem={onGenerateItem}
      />
    </section>
  );
}
