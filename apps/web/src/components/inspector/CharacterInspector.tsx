import { useEffect, useRef, useState } from "react";
import type { Character } from "@storyloom/shared";
import { Check, Copy, Loader2, Sparkles, Star, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

interface CharacterInspectorProps {
  character: Character;
  deepseekConfigured?: boolean;
  nodeImageId?: string;
  onSelectNodeImage?: (imageId: string | undefined) => void;
  onRemoveNode?: () => void;
  onUpdateCharacter: (
    id: string,
    patch: { name?: string; description?: string; outfit?: string }
  ) => void;
  onGeneratePrompts: (
    characterId: string,
    data: { hint?: string; language?: "en" | "zh" }
  ) => Promise<Character>;
  onUploadImage: (
    characterId: string,
    file: File,
    label: string
  ) => Promise<void>;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
}

export function CharacterInspector({
  character,
  deepseekConfigured = true,
  nodeImageId,
  onSelectNodeImage,
  onRemoveNode,
  onUpdateCharacter,
  onGeneratePrompts,
  onUploadImage,
  onSetDefaultImage,
  onDeleteImage,
}: CharacterInspectorProps) {
  const [name, setName] = useState(character.name);
  const [description, setDescription] = useState(character.description);
  const [outfit, setOutfit] = useState(character.outfit);
  const [promptHint, setPromptHint] = useState(
    character.geminiPrompts?.hint ?? ""
  );
  const [promptLang, setPromptLang] = useState<"en" | "zh">(
    character.geminiPrompts?.language ?? "en"
  );
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"portrait" | "fullBody" | null>(
    null
  );
  const [newLabel, setNewLabel] = useState("Q 版定妆");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(character.name);
    setDescription(character.description);
    setOutfit(character.outfit);
    setPromptHint(character.geminiPrompts?.hint ?? "");
    setPromptLang(character.geminiPrompts?.language ?? "en");
    setGenError(null);
  }, [
    character.id,
    character.name,
    character.description,
    character.outfit,
    character.geminiPrompts?.hint,
    character.geminiPrompts?.language,
  ]);

  const handleGenerate = async () => {
    setGenError(null);
    setGenerating(true);
    try {
      await onGeneratePrompts(character.id, {
        hint: promptHint.trim(),
        language: promptLang,
      });
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "生成失败，请重试");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (key: "portrait" | "fullBody", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      setGenError("复制失败，请手动选中复制");
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      await onUploadImage(
        character.id,
        file,
        newLabel.trim() || "默认形象"
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">
            {onSelectNodeImage ? "角色节点 / 全局角色" : "角色设定"}
          </h3>
          <p className="font-mono text-[11px] text-muted-foreground">
            {character.id}
          </p>
        </div>
        {onRemoveNode && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive"
            title="从画布移除"
            onClick={onRemoveNode}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>

      {onSelectNodeImage && character.images.length > 0 && (
        <div className="space-y-1.5 rounded-lg border bg-amber-500/5 p-2.5">
          <Label className="text-xs">当前节点选用的形象图</Label>
          <Select
            value={nodeImageId ?? "__default__"}
            onValueChange={(val) =>
              onSelectNodeImage(
                !val || val === "__default__" ? undefined : val
              )
            }
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">跟随角色默认形象</SelectItem>
              {character.images.map((img) => (
                <SelectItem key={img.id} value={img.id}>
                  {img.label}
                  {img.isDefault ? "（默认）" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="space-y-1.5">
        <Label className="text-xs">角色名</Label>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name.trim() && name.trim() !== character.name) {
              onUpdateCharacter(character.id, { name: name.trim() });
            }
          }}
          className="h-8 text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">穿搭描述</Label>
        <Input
          value={outfit}
          onChange={(e) => setOutfit(e.target.value)}
          onBlur={() => {
            if (outfit !== character.outfit) {
              onUpdateCharacter(character.id, { outfit });
            }
          }}
          placeholder="如：亮橙卫衣、藏青夹克..."
          className="h-8 text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">角色设定</Label>
        <Textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== character.description) {
              onUpdateCharacter(character.id, { description });
            }
          }}
          placeholder="性格、外貌特征、备注..."
          className="text-xs"
        />
      </div>

      <Separator />

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs">Gemini 定妆照 / 全身照 Prompt</Label>
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setPromptLang("en")}
              className={`rounded px-1.5 py-0.5 ${
                promptLang === "en"
                  ? "bg-background font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setPromptLang("zh")}
              className={`rounded px-1.5 py-0.5 ${
                promptLang === "zh"
                  ? "bg-background font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              中文
            </button>
          </div>
        </div>

        {!deepseekConfigured && (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
            未检测到 <code>DEEPSEEK_API_KEY</code>，请在根目录 <code>.env.local</code> 配置后重启 API。
          </p>
        )}

        <Textarea
          rows={2}
          value={promptHint}
          onChange={(e) => setPromptHint(e.target.value)}
          placeholder="可选补充提示（如：电影感写实 / 日系动画 / 暖色棚拍光），留空则直接根据上方角色信息生成..."
          className="text-xs"
        />

        <Button
          type="button"
          size="sm"
          disabled={generating}
          onClick={() => void handleGenerate()}
          className="h-8 w-full gap-1.5 text-xs"
        >
          {generating ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          {generating
            ? "DeepSeek 生成中..."
            : character.geminiPrompts
              ? "重新生成定妆照 & 全身照 Prompt"
              : "生成定妆照 & 全身照 Prompt"}
        </Button>

        {genError && (
          <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
            {genError}
          </p>
        )}

        {character.geminiPrompts && (
          <div className="space-y-2">
            <div className="space-y-1 rounded-lg border bg-muted/30 p-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium">定妆照 Prompt</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    void handleCopy(
                      "portrait",
                      character.geminiPrompts!.portraitPrompt
                    )
                  }
                  className="h-6 gap-1 px-1.5 text-[11px]"
                >
                  {copiedKey === "portrait" ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      复制
                    </>
                  )}
                </Button>
              </div>
              <p className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-muted-foreground select-all">
                {character.geminiPrompts.portraitPrompt}
              </p>
            </div>

            <div className="space-y-1 rounded-lg border bg-muted/30 p-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium">全身照 Prompt</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    void handleCopy(
                      "fullBody",
                      character.geminiPrompts!.fullBodyPrompt
                    )
                  }
                  className="h-6 gap-1 px-1.5 text-[11px]"
                >
                  {copiedKey === "fullBody" ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      复制
                    </>
                  )}
                </Button>
              </div>
              <p className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-muted-foreground select-all">
                {character.geminiPrompts.fullBodyPrompt}
              </p>
            </div>

            <p className="text-[10px] text-muted-foreground">
              复制后直接粘贴到 gemini.app 生图，生成的图片可在下方上传归档。
            </p>
          </div>
        )}
      </div>

      <Separator />

      <div className="space-y-2.5">
        <Label className="text-xs">形象图管理 ({character.images.length})</Label>

        <div className="flex gap-1.5">
          <Input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="图片标签（如：真人头像）"
            className="h-8 text-xs"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="h-8 shrink-0 gap-1 text-xs"
          >
            <Upload className="size-3.5" />
            {uploading ? "上传中" : "上传"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          {character.images.map((img) => (
            <div
              key={img.id}
              className="overflow-hidden rounded-lg border bg-background"
            >
              <div className="aspect-square w-full bg-muted">
                {img.assetUrl && (
                  <img
                    src={img.assetUrl}
                    alt={img.label}
                    className="size-full object-cover"
                  />
                )}
              </div>
              <div className="flex items-center justify-between gap-1 p-1.5">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-[11px] font-medium">
                    {img.label}
                  </span>
                  {img.isDefault && (
                    <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                      默认
                    </Badge>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {!img.isDefault && (
                    <button
                      type="button"
                      onClick={() => onSetDefaultImage(character.id, img.id)}
                      className="rounded p-0.5 text-muted-foreground hover:text-amber-500"
                      title="设为默认"
                    >
                      <Star className="size-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteImage(character.id, img.id)}
                    className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                    title="删除图片"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
