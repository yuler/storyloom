import {
  GEMINI_PROMPT_LEAD,
  PORTRAIT_PRESETS,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import { CharacterImageDropzone } from "./CharacterImageDropzone";
import { CharacterPromptBox } from "./CharacterPromptBox";
import { CopyRealPhotosButton } from "./CharacterRealPhotos";

// 填入的文本自带「参考真实照片和简介」引导语，可直接复制到 Gemini
const PORTRAIT_PROMPT_PRESETS = PORTRAIT_PRESETS.map((p) => ({
  ...p,
  text: p.text ? `${GEMINI_PROMPT_LEAD}生成该角色的定妆照。${p.text}` : "",
}));
const PORTRAIT_RANDOM_OPTIONS = PORTRAIT_PROMPT_PRESETS.filter(
  (p) => p.text
).map((p) => p.text);

interface CharacterPortraitTabProps {
  character: Character;
  images: CharacterImage[];
  deepseekConfigured: boolean;
  onGenerate: (requirement: string) => Promise<void>;
  onSavePrompt: (text: string) => Promise<void>;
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
  onGenerate,
  onSavePrompt,
  onUploadFiles,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterPortraitTabProps) {
  const prompt = character.geminiPrompts?.items.find(
    (item) => item.key === "portrait" || item.key === "character_sheet"
  )?.prompt;
  const realAssetIds = character.images
    .filter((i) => i.kind === "real")
    .map((i) => i.assetId);

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 transition-colors focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
      <CharacterPromptBox
        title="Gemini 定妆照 Prompt"
        resetKey={character.id}
        prompt={prompt}
        defaultValue={PORTRAIT_PROMPT_PRESETS[0].text}
        presets={PORTRAIT_PROMPT_PRESETS}
        randomOptions={PORTRAIT_RANDOM_OPTIONS}
        placeholder="描述想要的画风、全身视图、表情特写、配饰标注等，可点击右下角随机选风格，或按魔术棒通过 AI 优化生成..."
        helperText="在 gemini.app 附上上方真实照片并粘贴此 Prompt，生成单张定妆设定图后上传到下方。"
        deepseekConfigured={deepseekConfigured}
        headerActions={<CopyRealPhotosButton assetIds={realAssetIds} />}
        onGenerate={onGenerate}
        onSave={onSavePrompt}
      />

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
    </section>
  );
}
