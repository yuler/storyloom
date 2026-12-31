import { useEffect, useState } from "react";
import {
  AVATAR_RANDOM_PROMPTS,
  DEFAULT_AVATAR_PROMPT,
  VOICE_PROFILE_PRESETS,
  type Character,
  type CharacterImage,
  type CharacterPromptTarget,
} from "@storyloom/shared";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Mic,
  RotateCcw,
  Save,
  Sparkles,
} from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CharacterAvatarSlot } from "./CharacterAvatarSlot";
import { CharacterPromptBox } from "./CharacterPromptBox";

interface CharacterProfileCardProps {
  character: Character;
  textModelConfigured: boolean;
  onSaveProfile: (
    id: string,
    patch: {
      name: string;
      summary: string;
      description: string;
      voiceProfile: string;
    }
  ) => Promise<void>;
  onUploadAvatar: (characterId: string, file: File) => Promise<Character>;
  onRestoreAvatar: (
    characterId: string,
    prev: { assetId: string; label?: string }
  ) => Promise<void>;
  onRemoveAvatarSilent: (characterId: string, imageId: string) => Promise<void>;
  onDeleteAvatar: (characterId: string, imageId: string) => void;
  onGeneratePrompt: (
    characterId: string,
    target: CharacterPromptTarget,
    hint: string
  ) => Promise<void>;
  onSavePrompt: (
    characterId: string,
    target: CharacterPromptTarget,
    prompt: string
  ) => Promise<void>;
  onPreviewImage: (image: CharacterImage) => void;
}

export function CharacterProfileCard({
  character,
  textModelConfigured,
  onSaveProfile,
  onUploadAvatar,
  onRestoreAvatar,
  onRemoveAvatarSilent,
  onDeleteAvatar,
  onGeneratePrompt,
  onSavePrompt,
  onPreviewImage,
}: CharacterProfileCardProps) {
  const [name, setName] = useState(character.name);
  const [summary, setSummary] = useState(character.summary);
  const [description, setDescription] = useState(character.description);
  const [voiceProfile, setVoiceProfile] = useState(character.voiceProfile ?? "");
  const [voiceGenerating, setVoiceGenerating] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  useEffect(() => {
    setName(character.name);
    setSummary(character.summary);
    setDescription(character.description);
    setVoiceProfile(character.voiceProfile ?? "");
    setVoiceError(null);
    setSaveError(null);
    setJustSaved(false);
    setPromptOpen(false);
  }, [
    character.id,
    character.name,
    character.summary,
    character.description,
    character.voiceProfile,
  ]);

  const isDirty =
    name !== character.name ||
    summary !== character.summary ||
    description !== character.description ||
    voiceProfile !== (character.voiceProfile ?? "");

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setSaveError("角色名不能为空");
      return;
    }
    setSaveError(null);
    setSaving(true);
    try {
      await onSaveProfile(character.id, {
        name: trimmedName,
        summary: summary.trim(),
        description,
        voiceProfile: voiceProfile.trim(),
      });
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1800);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateVoice = async () => {
    setVoiceError(null);
    setVoiceGenerating(true);
    try {
      const res = await api.characters.generateVoiceProfile(character.id, {
        name: name.trim() || character.name,
        summary: summary.trim(),
        description,
        currentVoiceProfile: voiceProfile.trim(),
      });
      setVoiceProfile(res.voiceProfile);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "生成声线设定失败");
    } finally {
      setVoiceGenerating(false);
    }
  };

  const handleReset = () => {
    setName(character.name);
    setSummary(character.summary);
    setDescription(character.description);
    setVoiceProfile(character.voiceProfile ?? "");
    setVoiceError(null);
    setSaveError(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (isDirty && !saving) void handleSave();
    }
  };

  const avatarPromptItem = character.geminiPrompts?.items.find(
    (item) => item.key === "avatar"
  );
  const effectiveAvatarPrompt =
    avatarPromptItem?.prompt?.trim() || DEFAULT_AVATAR_PROMPT;

  const handleQuickCopyAvatarPrompt = async () => {
    try {
      await navigator.clipboard.writeText(effectiveAvatarPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1500);
    } catch {
      setSaveError("复制头像 Prompt 失败");
    }
  };

  return (
    <div
      className="space-y-4 rounded-xl border bg-card p-5 transition-colors focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40"
      onKeyDown={handleKeyDown}
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        <CharacterAvatarSlot
          character={character}
          onUploadAvatar={onUploadAvatar}
          onRestoreAvatar={onRestoreAvatar}
          onRemoveAvatarSilent={onRemoveAvatarSilent}
          onDeleteAvatar={onDeleteAvatar}
          onPreviewImage={onPreviewImage}
        />

        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-muted-foreground">
              {character.id}
            </span>
            <div className="flex h-7 items-center gap-1.5">
              {isDirty ? (
                <>
                  <span className="text-[11px] text-amber-600 dark:text-amber-400">
                    有未保存改动
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={saving}
                    onClick={handleReset}
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    <RotateCcw className="size-3" />
                    重置
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="h-7 gap-1 px-2.5 text-xs"
                  >
                    <Save className="size-3" />
                    {saving ? "保存中..." : "保存"}
                  </Button>
                </>
              ) : justSaved ? (
                <span className="flex items-center gap-1 text-[11px] text-emerald-600">
                  <Check className="size-3" />
                  已保存
                </span>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="char-name" className="text-xs text-muted-foreground">
                角色名字
              </Label>
              <Input
                id="char-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="输入角色名字"
                className="h-8 text-xs font-medium"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="char-summary" className="text-xs text-muted-foreground">
                简单简介
              </Label>
              <Input
                id="char-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="一句话概括人设（如：表面稳重实则劝酒狂魔）"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="char-desc" className="text-xs text-muted-foreground">
                角色设定
              </Label>
              <button
                type="button"
                onClick={() => setDescExpanded((v) => !v)}
                className="flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
              >
                <ChevronDown
                  className={descExpanded ? "size-3 rotate-180" : "size-3"}
                />
                {descExpanded ? "收起" : "展开"}
              </button>
            </div>
            <Textarea
              id="char-desc"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="详细外貌特征、性格、说话习惯、年龄背景等..."
              className={
                descExpanded
                  ? "text-xs leading-relaxed"
                  : "max-h-48 overflow-y-auto text-xs leading-relaxed"
              }
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label
                htmlFor="char-voice"
                className="flex items-center gap-1 text-xs text-muted-foreground"
              >
                <Mic className="size-3" />
                <span>声音设定（H3 跨镜头人声一致）</span>
              </Label>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!textModelConfigured || voiceGenerating}
                title={
                  textModelConfigured
                    ? "根据角色名与设定，用 AI 生成高辨识度声线描述"
                    : "请先配置文本模型 API Key"
                }
                onClick={() => void handleGenerateVoice()}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                {voiceGenerating ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Sparkles className="size-3" />
                )}
                {voiceGenerating ? "生成中..." : "AI 生成声线"}
              </Button>
            </div>
            <Textarea
              id="char-voice"
              rows={2}
              value={voiceProfile}
              onChange={(e) => setVoiceProfile(e.target.value)}
              placeholder="描述年龄性别、音色质感、语速与情绪特点（如：27岁年轻男性，清亮偏高亢，语速快、带吐槽叹气尾音）..."
              className="text-xs leading-relaxed"
            />
            <div className="flex flex-wrap items-center gap-1">
              {VOICE_PROFILE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setVoiceProfile(preset.text)}
                  title={preset.text}
                  className="rounded-full border bg-muted/40 px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-foreground"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {voiceError && (
              <p className="text-[11px] text-destructive">{voiceError}</p>
            )}
          </div>

          {saveError && (
            <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
              {saveError}
            </p>
          )}

          <div className="rounded-lg border bg-muted/20">
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <button
                type="button"
                onClick={() => setPromptOpen((v) => !v)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium text-foreground/90 hover:text-foreground"
              >
                {promptOpen ? (
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span>头像 Prompt</span>
                {!promptOpen && (
                  <span className="truncate text-[11px] font-normal text-muted-foreground">
                    点击展开编辑
                  </span>
                )}
              </button>
              {!promptOpen && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => void handleQuickCopyAvatarPrompt()}
                  className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      复制 Prompt
                    </>
                  )}
                </Button>
              )}
            </div>
            {promptOpen && (
              <div className="border-t p-2">
                <CharacterPromptBox
                  title="头像 Prompt"
                  resetKey={character.id}
                  placeholder="输入想要的头像风格（如：圆脸萌系、暖色柔光），可点击右下角随机选风格，或按魔术棒通过 AI 优化生成..."
                  helperText="在 gemini.app 附上真实照片并粘贴此 Prompt，生成 1:1 Q 版头像后可直接粘贴回左侧头像槽。"
                  prompt={avatarPromptItem?.prompt}
                  defaultValue={DEFAULT_AVATAR_PROMPT}
                  textModelConfigured={textModelConfigured}
                  onGenerate={(text) =>
                    onGeneratePrompt(character.id, "avatar", text)
                  }
                  onSave={(text) => onSavePrompt(character.id, "avatar", text)}
                  randomOptions={AVATAR_RANDOM_PROMPTS}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
