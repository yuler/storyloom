import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Dices, Loader2, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export interface PromptPresetOption {
  id: string;
  label: string;
  text: string;
}

interface CharacterPromptBoxProps {
  title: string;
  placeholder: string;
  helperText: string;
  prompt?: string | null;
  /** prompt 为空时的默认填充内容（例如定妆照默认预设）。 */
  defaultValue?: string;
  /** 切换角色 / 服装时用于重置本地编辑态。 */
  resetKey?: string;
  deepseekConfigured: boolean;
  /** 点击右下角魔术棒触发：结合角色信息与当前文本原地 AI 优化/生成完整 Prompt。 */
  onGenerate: (text: string) => Promise<void>;
  /** 提供后，手动编辑的内容会防抖自动保存。 */
  onSave?: (text: string) => Promise<void>;
  /** 可选版式 / 画风预设胶囊，点击直接填入输入框。 */
  presets?: readonly PromptPresetOption[];
  /** 提供后在输入框右下角显示「随机」图标按钮。 */
  randomOptions?: readonly string[];
  /** 显示在标题栏右侧（如「复制真实照」按钮）。 */
  headerActions?: ReactNode;
  rows?: number;
}

export function CharacterPromptBox({
  title,
  placeholder,
  helperText,
  prompt,
  defaultValue = "",
  resetKey,
  deepseekConfigured,
  onGenerate,
  onSave,
  presets,
  randomOptions,
  headerActions,
  rows = 4,
}: CharacterPromptBoxProps) {
  const [value, setValue] = useState(prompt || defaultValue);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">(
    "idle"
  );
  const valueRef = useRef(value);
  const onSaveRef = useRef(onSave);
  valueRef.current = value;
  onSaveRef.current = onSave;

  // 切换角色 / 服装：无条件重置
  useEffect(() => {
    setValue(prompt || defaultValue);
    setDirty(false);
    setSaveState("idle");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  // 外部 prompt 更新（如 AI 生成）：有未保存的编辑时不覆盖
  useEffect(() => {
    if (dirty) return;
    setValue(prompt || defaultValue);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt, defaultValue]);

  const edit = (next: string) => {
    setValue(next);
    setDirty(true);
    setSaveState("idle");
  };

  // 手动编辑后防抖自动保存
  useEffect(() => {
    if (!dirty || !onSaveRef.current) return;
    const timer = setTimeout(async () => {
      const text = value.trim();
      setSaveState("saving");
      try {
        await onSaveRef.current?.(text);
        if (valueRef.current.trim() === text) setDirty(false);
        setSaveState("saved");
      } catch (err) {
        setSaveState("idle");
        setError(err instanceof Error ? err.message : "保存失败，请重试");
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [dirty, value]);

  const handleGenerate = async () => {
    setError(null);
    setDirty(false);
    setGenerating(true);
    try {
      await onGenerate(value.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 优化失败，请重试");
    } finally {
      setGenerating(false);
    }
  };

  const handleRandom = () => {
    if (!randomOptions?.length) return;
    const pool = randomOptions.filter((o) => o !== value);
    const list = pool.length > 0 ? pool : randomOptions;
    edit(list[Math.floor(Math.random() * list.length)]);
  };

  const handleCopy = async () => {
    const text = value.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("复制失败，请手动选中复制");
    }
  };

  const hasText = value.trim().length > 0;

  return (
    <div className="space-y-2 rounded-lg border bg-muted/25 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium">{title}</span>
        <div className="flex items-center gap-1.5">
          {onSave && (dirty || saveState !== "idle") && (
            <span className="text-[11px] text-muted-foreground">
              {saveState === "saving"
                ? "保存中..."
                : saveState === "saved" && !dirty
                  ? "已保存"
                  : "未保存"}
            </span>
          )}
          {headerActions}
          {hasText && (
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

      {presets && presets.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => {
            const active =
              preset.text.length > 0
                ? value === preset.text
                : value.trim().length === 0;
            return (
              <Button
                key={preset.id}
                type="button"
                size="xs"
                variant={active ? "default" : "outline"}
                disabled={generating}
                onClick={() => edit(preset.text)}
                className="h-7 px-2.5 text-xs"
              >
                {preset.label}
              </Button>
            );
          })}
        </div>
      )}

      {!deepseekConfigured && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
          未检测到 <code>DEEPSEEK_API_KEY</code>，请在根目录{" "}
          <code>.env.local</code> 配置后重启 API。
        </p>
      )}

      <div className="relative">
        <Textarea
          rows={rows}
          value={value}
          disabled={generating}
          onChange={(e) => edit(e.target.value)}
          placeholder={placeholder}
          className="bg-background pb-9 text-xs leading-relaxed"
        />
        <div className="absolute bottom-1.5 right-1.5 flex gap-1">
          {randomOptions && randomOptions.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              title="随机风格"
              aria-label="随机风格"
              disabled={generating}
              onClick={handleRandom}
            >
              <Dices />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title={hasText ? "AI 优化 Prompt" : "AI 生成 Prompt"}
            aria-label="AI 优化 Prompt"
            disabled={generating}
            onClick={() => void handleGenerate()}
          >
            {generating ? (
              <Loader2 className="animate-spin" />
            ) : (
              <WandSparkles />
            )}
          </Button>
        </div>
      </div>

      {error && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </p>
      )}

      <p className="text-[11px] text-muted-foreground">{helperText}</p>
    </div>
  );
}
