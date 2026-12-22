import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Dices, Loader2, Sparkles, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface CharacterPromptBoxProps {
  title: string;
  buttonLabel: string;
  placeholder: string;
  helperText: string;
  prompt?: string | null;
  initialHint?: string;
  deepseekConfigured: boolean;
  onGenerate: (hint: string) => Promise<void>;
  /** 提供后在输入框右下角显示「AI 优化」图标按钮。 */
  onRefine?: (hint: string) => Promise<string>;
  /** 提供后在输入框右下角显示「随机」图标按钮。 */
  randomOptions?: readonly string[];
  /** 显示在标题栏右侧（如「复制真实照」按钮）。 */
  headerActions?: ReactNode;
}

export function CharacterPromptBox({
  title,
  buttonLabel,
  placeholder,
  helperText,
  prompt,
  initialHint = "",
  deepseekConfigured,
  onGenerate,
  onRefine,
  randomOptions,
  headerActions,
}: CharacterPromptBoxProps) {
  const [hint, setHint] = useState(initialHint);
  const [generating, setGenerating] = useState(false);
  const [refining, setRefining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setHint(initialHint);
    setError(null);
  }, [initialHint]);

  const handleGenerate = async () => {
    setError(null);
    setGenerating(true);
    try {
      await onGenerate(hint.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败，请重试");
    } finally {
      setGenerating(false);
    }
  };

  const handleRefine = async () => {
    if (!onRefine) return;
    setError(null);
    setRefining(true);
    try {
      setHint(await onRefine(hint.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "优化失败，请重试");
    } finally {
      setRefining(false);
    }
  };

  const handleRandom = () => {
    if (!randomOptions?.length) return;
    const pool = randomOptions.filter((o) => o !== hint);
    const list = pool.length > 0 ? pool : randomOptions;
    setHint(list[Math.floor(Math.random() * list.length)]);
  };

  const handleCopy = async () => {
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
    <div className="space-y-2 rounded-lg border bg-muted/25 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium">{title}</span>
        <div className="flex items-center gap-1.5">
          {headerActions}
          {prompt && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void handleCopy()}
              className="h-6 gap-1 px-2 text-[11px]"
            >
              {copied ? (
                <>
                  <Check className="size-3 text-emerald-600" />
                  已复制 Prompt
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
      </div>

      {!deepseekConfigured && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
          未检测到 <code>DEEPSEEK_API_KEY</code>，请在根目录 <code>.env.local</code> 配置后重启 API。
        </p>
      )}

      <div className="space-y-2">
        <div className="relative">
          <Textarea
            rows={3}
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            placeholder={placeholder}
            className={`bg-background text-xs leading-relaxed ${
              onRefine || randomOptions ? "pb-9" : ""
            }`}
          />
          {(onRefine || randomOptions) && (
            <div className="absolute bottom-1.5 right-1.5 flex gap-1">
              {randomOptions && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  title="随机风格"
                  aria-label="随机风格"
                  disabled={generating || refining}
                  onClick={handleRandom}
                >
                  <Dices />
                </Button>
              )}
              {onRefine && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  title={hint.trim() ? "AI 优化描述" : "AI 生成描述"}
                  aria-label="AI 优化描述"
                  disabled={generating || refining}
                  onClick={() => void handleRefine()}
                >
                  {refining ? <Loader2 className="animate-spin" /> : <WandSparkles />}
                </Button>
              )}
            </div>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          disabled={generating || refining}
          onClick={() => void handleGenerate()}
          className="h-8 gap-1.5 text-xs"
        >
          {generating ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          {generating ? "生成中..." : prompt ? `重新${buttonLabel}` : buttonLabel}
        </Button>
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
          <p className="text-[11px] text-muted-foreground">{helperText}</p>
        </div>
      )}
    </div>
  );
}
