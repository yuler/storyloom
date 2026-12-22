import { useState } from "react";
import {
  PORTRAIT_PRESETS,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CharacterImageDropzone } from "./CharacterImageDropzone";
import { CopyRealPhotosButton } from "./CharacterRealPhotos";

interface CharacterPortraitTabProps {
  character: Character;
  images: CharacterImage[];
  deepseekConfigured: boolean;
  onGenerate: (requirement: string) => Promise<void>;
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
  onUploadFiles,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterPortraitTabProps) {
  const [presetId, setPresetId] = useState(PORTRAIT_PRESETS[0].id);
  const [text, setText] = useState(PORTRAIT_PRESETS[0].text);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prompt = character.geminiPrompts?.items.find(
    (item) => item.key === "portrait" || item.key === "character_sheet"
  )?.prompt;
  const realAssetIds = character.images
    .filter((i) => i.kind === "real")
    .map((i) => i.assetId);

  const choose = (id: string) => {
    const preset = PORTRAIT_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setText(preset.text);
  };

  const generate = async () => {
    setError(null);
    setGenerating(true);
    try {
      await onGenerate(text.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败，请重试");
    } finally {
      setGenerating(false);
    }
  };

  const copy = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("复制失败，请手动选中复制");
    }
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <div className="space-y-3 rounded-lg border bg-muted/25 p-3">
        <div className="space-y-1.5">
          <Label className="text-xs">版式 / 画风</Label>
          <div className="flex flex-wrap gap-1.5">
            {PORTRAIT_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                type="button"
                size="xs"
                variant={presetId === preset.id ? "default" : "outline"}
                onClick={() => choose(preset.id)}
                className="h-7 px-2.5 text-xs"
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            版式要求（可微调，仅用于本次生成）
          </Label>
          <Textarea
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="描述想要的画风、全身视图、表情特写、配饰标注等..."
            className="bg-background text-xs leading-relaxed"
          />
        </div>

        {!deepseekConfigured && (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
            未检测到 <code>DEEPSEEK_API_KEY</code>，请在根目录{" "}
            <code>.env.local</code> 配置后重启 API。
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={generating}
            onClick={() => void generate()}
            className="h-8 gap-1.5 text-xs"
          >
            {generating ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {generating
              ? "生成中..."
              : prompt
                ? "重新生成定妆照 Prompt"
                : "生成定妆照 Prompt"}
          </Button>
          <CopyRealPhotosButton
            assetIds={realAssetIds}
            size="sm"
            onError={setError}
          />
          {prompt && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copy()}
              className="h-7 gap-1.5 px-2.5 text-xs"
            >
              {copied ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {copied ? "已复制 Prompt" : "复制 Prompt"}
            </Button>
          )}
        </div>

        {error && (
          <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
            {error}
          </p>
        )}

        {prompt && (
          <div className="space-y-1.5">
            <p className="whitespace-pre-wrap break-words rounded-md border bg-background p-2.5 text-[11px] leading-relaxed text-muted-foreground select-all">
              {prompt}
            </p>
            <p className="text-[11px] text-muted-foreground">
              在 gemini.app 附上上方真实照片并粘贴此 Prompt，生成单张定妆设定图后上传到下方。
            </p>
          </div>
        )}
      </div>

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
