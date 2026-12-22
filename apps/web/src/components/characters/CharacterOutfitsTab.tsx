import { useEffect, useState } from "react";
import {
  GEMINI_PROMPT_LEAD,
  OUTFIT_PRESETS,
  OUTFIT_STYLE_PRESETS,
  type Character,
  type CharacterImage,
  type CharacterOutfit,
} from "@storyloom/shared";
import { Check, Plus, RotateCcw, Save, Shirt, Star, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CharacterImageDropzone } from "./CharacterImageDropzone";
import { CharacterPromptBox } from "./CharacterPromptBox";
import { CopyRealPhotosButton } from "./CharacterRealPhotos";

const OUTFIT_PROMPT_STYLES = [
  { id: "live2d", label: "Live2D 换装稿", style: OUTFIT_STYLE_PRESETS[0] },
  { id: "cel", label: "日系赛璐璐", style: OUTFIT_STYLE_PRESETS[1] },
  { id: "blindbox", label: "3D 盲盒 Q 版", style: OUTFIT_STYLE_PRESETS[2] },
] as const;

interface CharacterOutfitsTabProps {
  character: Character;
  deepseekConfigured: boolean;
  onCreateOutfit: (
    characterId: string,
    data: { name: string; description?: string }
  ) => Promise<void>;
  onUpdateOutfit: (
    characterId: string,
    outfitId: string,
    patch: { name?: string; description?: string; isDefault?: boolean }
  ) => Promise<void>;
  onDeleteOutfit: (characterId: string, outfitId: string) => Promise<void>;
  onGenerateOutfitPrompt: (
    characterId: string,
    outfitId: string,
    hint: string
  ) => Promise<void>;
  onSaveOutfitPrompt: (
    characterId: string,
    outfitId: string,
    prompt: string
  ) => Promise<void>;
  onUploadOutfitImages: (
    characterId: string,
    outfitId: string,
    files: File[]
  ) => Promise<void>;
  onRenameImage: (characterId: string, imageId: string, label: string) => void;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

interface OutfitCardProps {
  characterId: string;
  outfit: CharacterOutfit;
  images: CharacterImage[];
  realAssetIds: string[];
  deepseekConfigured: boolean;
  onUpdateOutfit: CharacterOutfitsTabProps["onUpdateOutfit"];
  onDeleteOutfit: CharacterOutfitsTabProps["onDeleteOutfit"];
  onGenerateOutfitPrompt: CharacterOutfitsTabProps["onGenerateOutfitPrompt"];
  onSaveOutfitPrompt: CharacterOutfitsTabProps["onSaveOutfitPrompt"];
  onUploadOutfitImages: CharacterOutfitsTabProps["onUploadOutfitImages"];
  onRenameImage: CharacterOutfitsTabProps["onRenameImage"];
  onSetDefaultImage: CharacterOutfitsTabProps["onSetDefaultImage"];
  onDeleteImage: CharacterOutfitsTabProps["onDeleteImage"];
  onPreviewImage: CharacterOutfitsTabProps["onPreviewImage"];
}

function OutfitCard({
  characterId,
  outfit,
  images,
  realAssetIds,
  deepseekConfigured,
  onUpdateOutfit,
  onDeleteOutfit,
  onGenerateOutfitPrompt,
  onSaveOutfitPrompt,
  onUploadOutfitImages,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: OutfitCardProps) {
  const [name, setName] = useState(outfit.name);
  const [description, setDescription] = useState(outfit.description);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setName(outfit.name);
    setDescription(outfit.description);
  }, [outfit.id, outfit.name, outfit.description]);

  const isDirty = name !== outfit.name || description !== outfit.description;

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onUpdateOutfit(characterId, outfit.id, {
        name: trimmed,
        description,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } finally {
      setSaving(false);
    }
  };

  // 3 个版本的服装图 prompt，自带引导语 + 穿搭描述，可直接复制到 Gemini
  const outfitLook = outfit.description.trim()
    ? `「${outfit.name}」：${outfit.description.trim()}`
    : `「${outfit.name}」`;
  const outfitPromptPresets = OUTFIT_PROMPT_STYLES.map(({ id, label, style }) => ({
    id,
    label,
    text: `${GEMINI_PROMPT_LEAD}生成该角色穿着${outfitLook}的换装设定图。${style}`,
  }));

  const handleGenerate = async (hint: string) => {
    if (isDirty && name.trim()) {
      await onUpdateOutfit(characterId, outfit.id, {
        name: name.trim(),
        description,
      });
    }
    await onGenerateOutfitPrompt(characterId, outfit.id, hint);
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 transition-colors focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shirt className="size-4 text-primary" />
          <h3 className="text-sm font-semibold">{outfit.name}</h3>
          {outfit.isDefault && (
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
              默认服装
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {images.length} 张照片
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isDirty ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={saving}
                onClick={() => {
                  setName(outfit.name);
                  setDescription(outfit.description);
                }}
                className="h-7 gap-1 px-2 text-xs"
              >
                <RotateCcw className="size-3" />
                重置
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={saving || !name.trim()}
                onClick={() => void handleSave()}
                className="h-7 gap-1 px-2.5 text-xs"
              >
                <Save className="size-3" />
                {saving ? "保存中..." : "保存"}
              </Button>
            </>
          ) : saved ? (
            <span className="flex items-center gap-1 text-[11px] text-emerald-600">
              <Check className="size-3" />
              已保存
            </span>
          ) : null}

          {!outfit.isDefault && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() =>
                void onUpdateOutfit(characterId, outfit.id, { isDefault: true })
              }
              className="h-7 gap-1 px-2 text-[11px]"
            >
              <Star className="size-3" />
              设为默认服装
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void onDeleteOutfit(characterId, outfit.id)}
            className="size-7 text-muted-foreground hover:text-destructive"
            title="删除该套服装"
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">快速选择穿搭</Label>
        <div className="flex flex-wrap gap-1.5">
          {OUTFIT_PRESETS.filter((p) => p.description).map((preset) => (
            <Button
              key={preset.id}
              type="button"
              size="xs"
              variant={description === preset.description ? "default" : "outline"}
              onClick={() => setDescription(preset.description)}
              className="h-7 px-2.5 text-xs"
            >
              {preset.name}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">服装名称</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="如：日常卫衣、西装正装..."
            className="h-8 text-xs"
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs text-muted-foreground">穿搭描述</Label>
          <Textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="衣服款式、配色、材质、配饰、鞋履等细节..."
            className="text-xs leading-relaxed"
          />
        </div>
      </div>

      <CharacterPromptBox
        title={`「${outfit.name}」Gemini 服装图 Prompt`}
        resetKey={outfit.id}
        placeholder="输入风格或版式要求，可点击右下角随机选风格，或按魔术棒通过 AI 结合穿搭描述优化生成..."
        helperText="在 gemini.app 附上角色真实照或定妆照并粘贴此 Prompt，生成换装设定图后上传到下方。"
        prompt={outfit.geminiPrompt?.prompt}
        defaultValue={outfitPromptPresets[0].text}
        presets={outfitPromptPresets}
        deepseekConfigured={deepseekConfigured}
        headerActions={<CopyRealPhotosButton assetIds={realAssetIds} />}
        randomOptions={outfitPromptPresets.map((p) => p.text)}
        onGenerate={handleGenerate}
        onSave={(text) => onSaveOutfitPrompt(characterId, outfit.id, text)}
      />

      <CharacterImageDropzone
        title="服装照片"
        images={images}
        allowDefault
        emptyText="暂无这套服装的照片，上传后可在画布和分镜中直接选用。"
        onUploadFiles={(files) =>
          onUploadOutfitImages(characterId, outfit.id, files)
        }
        onRenameImage={(imageId, label) =>
          onRenameImage(characterId, imageId, label)
        }
        onSetDefaultImage={(imageId) => onSetDefaultImage(characterId, imageId)}
        onDeleteImage={(imageId) => onDeleteImage(characterId, imageId)}
        onPreviewImage={onPreviewImage}
      />
    </section>
  );
}

export function CharacterOutfitsTab({
  character,
  deepseekConfigured,
  onCreateOutfit,
  onUpdateOutfit,
  onDeleteOutfit,
  onGenerateOutfitPrompt,
  onSaveOutfitPrompt,
  onUploadOutfitImages,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterOutfitsTabProps) {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await onCreateOutfit(character.id, {
        name: trimmed,
        description: newDesc.trim(),
      });
      setNewName("");
      setNewDesc("");
      setAdding(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">
            服装衣橱（{character.outfits.length} 套）
          </h3>
          <p className="text-xs text-muted-foreground">
            为角色配置多套不同场景的服装，每套可单独描述、生成换装 Prompt 并上传多张服装照片。
          </p>
        </div>
        {!adding && (
          <Button
            type="button"
            size="sm"
            onClick={() => setAdding(true)}
            className="h-8 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" />
            新增服装
          </Button>
        )}
      </div>

      {adding && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="space-y-3 rounded-xl border border-primary/40 bg-card p-4 transition-colors focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/40"
        >
          <div className="text-xs font-semibold">新增一套服装</div>
          <div className="flex flex-wrap gap-1.5">
            {OUTFIT_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                type="button"
                size="xs"
                variant={
                  preset.name && newName === preset.name ? "default" : "outline"
                }
                onClick={() => {
                  setNewName(preset.name);
                  setNewDesc(preset.description);
                }}
                className="h-7 px-2.5 text-xs"
              >
                {preset.name || "自定义"}
              </Button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">服装名称</Label>
              <Input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={`如：服装 ${character.outfits.length + 1} / 居家服 / 正装`}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs text-muted-foreground">
                穿搭描述（可选）
              </Label>
              <Textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="亮橙连帽卫衣、深色休闲裤、白色板鞋..."
                className="text-xs leading-relaxed"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={submitting}
              onClick={() => setAdding(false)}
              className="h-7 text-xs"
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting || !newName.trim()}
              className="h-7 text-xs"
            >
              {submitting ? "添加中..." : "确认添加"}
            </Button>
          </div>
        </form>
      )}

      {character.outfits.length === 0 && !adding ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/50 py-12 text-center">
          <Shirt className="size-7 text-muted-foreground/50" />
          <p className="text-xs font-medium">还没有为该角色配置服装</p>
          <p className="text-xs text-muted-foreground">
            点击右上角「新增服装」添加第一套穿搭与服装照片。
          </p>
        </div>
      ) : (
        character.outfits.map((outfit) => (
          <OutfitCard
            key={outfit.id}
            characterId={character.id}
            outfit={outfit}
            images={character.images.filter(
              (img) => img.kind === "outfit" && img.outfitId === outfit.id
            )}
            realAssetIds={character.images
              .filter((img) => img.kind === "real")
              .map((img) => img.assetId)}
            deepseekConfigured={deepseekConfigured}
            onUpdateOutfit={onUpdateOutfit}
            onDeleteOutfit={onDeleteOutfit}
            onGenerateOutfitPrompt={onGenerateOutfitPrompt}
            onSaveOutfitPrompt={onSaveOutfitPrompt}
            onUploadOutfitImages={onUploadOutfitImages}
            onRenameImage={onRenameImage}
            onSetDefaultImage={onSetDefaultImage}
            onDeleteImage={onDeleteImage}
            onPreviewImage={onPreviewImage}
          />
        ))
      )}
    </div>
  );
}
