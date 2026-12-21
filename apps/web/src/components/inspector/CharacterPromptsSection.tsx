import { useEffect, useState } from "react";
import { CHARACTER_IMAGE_KIND_LABELS, type Character } from "@storyloom/shared";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface CharacterPromptsSectionProps {
  character: Character;
  deepseekConfigured: boolean;
  onGeneratePrompts: (
    characterId: string,
    data: { hint?: string }
  ) => Promise<Character>;
}

export function CharacterPromptsSection({
  character,
  deepseekConfigured,
  onGeneratePrompts,
}: CharacterPromptsSectionProps) {
  const prompts = character.geminiPrompts;
  const [hint, setHint] = useState(prompts?.hint ?? "");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setHint(prompts?.hint ?? "");
    setError(null);
  }, [character.id, prompts?.hint]);

  const handleGenerate = async () => {
    setError(null);
    setGenerating(true);
    try {
      await onGeneratePrompts(character.id, { hint: hint.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败，请重试");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      setError("复制失败，请手动选中复制");
    }
  };

  const handleCopyAll = async () => {
    if (!prompts) return;
    if (prompts.items.length === 1) {
      await handleCopy(prompts.items[0].key, prompts.items[0].prompt);
      return;
    }
    const body = prompts.items
      .map(
        (item, idx) =>
          `${idx + 1}. 【${item.label}（${CHARACTER_IMAGE_KIND_LABELS[item.kind]}）】\n${item.prompt}`
      )
      .join("\n\n");
    await handleCopy("__all__", body);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <Label className="text-xs">Gemini 角色设定图 Prompt</Label>
      </div>

      {!deepseekConfigured && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
          未检测到 <code>DEEPSEEK_API_KEY</code>，请在根目录 <code>.env.local</code> 配置后重启 API。
        </p>
      )}

      <Textarea
        rows={2}
        value={hint}
        onChange={(e) => setHint(e.target.value)}
        placeholder="可选补充提示（如：Live2D 设定稿 / 3D 盲盒 Q 版 / 日系赛璐璐 / 暖色柔光），留空则默认生成 Q 版 Live2D 风格单张设定图..."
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
          : prompts
            ? "重新生成设定图 Prompt"
            : "生成角色设定图 Prompt"}
      </Button>

      {error && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </p>
      )}

      {prompts && (
        <div className="space-y-2">
          {prompts.items.length > 1 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleCopyAll()}
              className="h-8 w-full gap-1.5 text-xs"
            >
              {copiedKey === "__all__" ? (
                <>
                  <Check className="size-3.5 text-emerald-600" />
                  已复制全部 Prompt
                </>
              ) : (
                <>
                  <Copy className="size-3.5" />
                  一键复制全部 Prompt（直接发给 Gemini）
                </>
              )}
            </Button>
          )}
          {prompts.items.map((item) => (
            <div key={item.key} className="space-y-1.5 rounded-lg border bg-muted/30 p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[11px] font-medium">
                  {item.label}
                  <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                    {prompts.items.length === 1
                      ? "单张设定图"
                      : CHARACTER_IMAGE_KIND_LABELS[item.kind]}
                  </Badge>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void handleCopy(item.key, item.prompt)}
                  className="h-6 gap-1 px-1.5 text-[11px]"
                >
                  {copiedKey === item.key ? (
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
                {item.prompt}
              </p>
            </div>
          ))}
          <p className="text-[10px] text-muted-foreground">
            在 gemini.app 里先附上上方参考图，再粘贴 Prompt 一次生成单张 Live2D 风格角色设定图（含全身定妆与配饰细节）；生成后上传到下方定妆照，供视频生成参考。
          </p>
        </div>
      )}
    </div>
  );
}
