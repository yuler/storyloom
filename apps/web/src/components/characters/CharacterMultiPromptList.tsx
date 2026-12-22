import { useEffect, useRef, useState } from "react";
import type { CharacterPromptItem, PortraitPreset } from "@storyloom/shared";
import {
  Check,
  Copy,
  Dices,
  Loader2,
  Plus,
  Shuffle,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface PromptDraft {
  key: string;
  label: string;
  prompt: string;
}

interface CharacterMultiPromptListProps {
  title: string;
  itemLabelPrefix: string;
  keyPrefix: string;
  resetKey: string;
  items: CharacterPromptItem[];
  presets: readonly PortraitPreset[];
  placeholder: string;
  helperText: string;
  deepseekConfigured: boolean;
  onSaveItems: (items: PromptDraft[]) => Promise<void>;
  onGenerateItem: (item: PromptDraft) => Promise<void>;
}

function pickDistinctPresets(
  presets: readonly PortraitPreset[],
  count: number
): PortraitPreset[] {
  const pool = [...presets];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked: PortraitPreset[] = [];
  for (let i = 0; i < count; i++) {
    picked.push(pool[i % pool.length]);
  }
  return picked;
}

function toDrafts(items: CharacterPromptItem[]): PromptDraft[] {
  return items.map((item) => ({
    key: item.key,
    label: item.label,
    prompt: item.prompt,
  }));
}

export function CharacterMultiPromptList({
  title,
  itemLabelPrefix,
  keyPrefix,
  resetKey,
  items,
  presets,
  placeholder,
  helperText,
  deepseekConfigured,
  onSaveItems,
  onGenerateItem,
}: CharacterMultiPromptListProps) {
  const [drafts, setDrafts] = useState<PromptDraft[]>(() => toDrafts(items));
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">(
    "idle"
  );
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftsRef = useRef(drafts);
  const onSaveRef = useRef(onSaveItems);
  draftsRef.current = drafts;
  onSaveRef.current = onSaveItems;

  useEffect(() => {
    setDrafts(toDrafts(items));
    setDirty(false);
    setSaveState("idle");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const itemsSignature = items
    .map((i) => `${i.key}:${i.label}:${i.prompt}`)
    .join("|");
  useEffect(() => {
    if (dirty) return;
    setDrafts(toDrafts(items));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsSignature]);

  const updateDrafts = (next: PromptDraft[]) => {
    setDrafts(next);
    setDirty(true);
    setSaveState("idle");
    setError(null);
  };

  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(async () => {
      const snapshot = draftsRef.current.map((d) => ({
        key: d.key,
        label: d.label,
        prompt: d.prompt,
      }));
      setSaveState("saving");
      try {
        await onSaveRef.current(snapshot);
        setDirty(false);
        setSaveState("saved");
      } catch (err) {
        setSaveState("idle");
        setError(err instanceof Error ? err.message : "保存失败，请重试");
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [dirty, drafts]);

  const handleEditPrompt = (key: string, prompt: string, label?: string) => {
    updateDrafts(
      drafts.map((d) =>
        d.key === key ? { ...d, prompt, ...(label ? { label } : {}) } : d
      )
    );
  };

  const handleRandomOne = (key: string) => {
    if (presets.length === 0) return;
    const current = drafts.find((d) => d.key === key);
    const pool = presets.filter((p) => p.text !== current?.prompt);
    const list = pool.length > 0 ? pool : presets;
    const chosen = list[Math.floor(Math.random() * list.length)];
    const idx = drafts.findIndex((d) => d.key === key);
    handleEditPrompt(
      key,
      chosen.text,
      `${itemLabelPrefix} ${idx + 1} · ${chosen.label}`
    );
  };

  const handleShuffleAll = () => {
    if (presets.length === 0) return;
    const picked = pickDistinctPresets(presets, drafts.length);
    updateDrafts(
      drafts.map((d, idx) => ({
        ...d,
        label: `${itemLabelPrefix} ${idx + 1} · ${picked[idx].label}`,
        prompt: picked[idx].text,
      }))
    );
  };

  const handleAdd = () => {
    const usedTexts = new Set(drafts.map((d) => d.prompt));
    const unused = presets.find((p) => !usedTexts.has(p.text));
    const chosen = unused ?? presets[drafts.length % presets.length];
    const nextNum = drafts.length + 1;
    const nextKey = `${keyPrefix}_${Date.now().toString(36)}`;
    updateDrafts([
      ...drafts,
      {
        key: nextKey,
        label: chosen
          ? `${itemLabelPrefix} ${nextNum} · ${chosen.label}`
          : `${itemLabelPrefix} ${nextNum}`,
        prompt: chosen?.text ?? "",
      },
    ]);
  };

  const handleDelete = (key: string) => {
    if (drafts.length <= 1) return;
    updateDrafts(drafts.filter((d) => d.key !== key));
  };

  const handleCopy = async (item: PromptDraft) => {
    const text = item.prompt.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(item.key);
      setTimeout(() => setCopiedKey((k) => (k === item.key ? null : k)), 1500);
    } catch {
      setError("复制失败，请手动选中复制");
    }
  };

  const handleGenerate = async (item: PromptDraft) => {
    setError(null);
    setGeneratingKey(item.key);
    try {
      if (dirty) {
        await onSaveRef.current(draftsRef.current);
        setDirty(false);
      }
      await onGenerateItem(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 优化失败，请重试");
    } finally {
      setGeneratingKey(null);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold">{title}</span>
          <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">
            {drafts.length} 条
          </Badge>
          {(dirty || saveState !== "idle") && (
            <span className="text-[11px] text-muted-foreground">
              {saveState === "saving"
                ? "保存中..."
                : saveState === "saved" && !dirty
                  ? "已保存"
                  : "未保存"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {presets.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={generatingKey !== null}
              onClick={handleShuffleAll}
              className="h-6 gap-1 px-2 text-[11px]"
              title="从系统预设风格中随机抽取新的一组 Prompt"
            >
              <Shuffle className="size-3" />
              随机换一批
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={generatingKey !== null}
            onClick={handleAdd}
            className="h-6 gap-1 px-2 text-[11px]"
          >
            <Plus className="size-3" />
            添加 Prompt
          </Button>
        </div>
      </div>

      {!deepseekConfigured && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
          未检测到 <code>DEEPSEEK_API_KEY</code>，AI 优化功能不可用（可直接选择预设或手动编辑）。
        </p>
      )}

      <div className="space-y-2.5">
        {drafts.map((item, idx) => {
          const isGenerating = generatingKey === item.key;
          const isCopied = copiedKey === item.key;
          return (
            <div
              key={item.key}
              className="space-y-2 rounded-lg border bg-background p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-foreground/85">
                    #{idx + 1}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {presets.map((preset) => {
                      const active = item.prompt === preset.text;
                      return (
                        <Button
                          key={preset.id}
                          type="button"
                          size="xs"
                          variant={active ? "default" : "outline"}
                          disabled={isGenerating}
                          onClick={() =>
                            handleEditPrompt(
                              item.key,
                              preset.text,
                              `${itemLabelPrefix} ${idx + 1} · ${preset.label}`
                            )
                          }
                          className="h-5 px-2 text-[10px]"
                        >
                          {preset.label}
                        </Button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {item.prompt.trim() && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void handleCopy(item)}
                      className="h-6 gap-1 px-2 text-[11px]"
                    >
                      {isCopied ? (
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
                  )}
                  {drafts.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={isGenerating}
                      onClick={() => handleDelete(item.key)}
                      title="删除这条 Prompt"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>

              <div className="relative">
                <Textarea
                  rows={3}
                  value={item.prompt}
                  disabled={isGenerating}
                  onChange={(e) => handleEditPrompt(item.key, e.target.value)}
                  placeholder={placeholder}
                  className="pb-8 text-xs leading-relaxed"
                />
                <div className="absolute bottom-1.5 right-1.5 flex gap-1">
                  {presets.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="随机风格"
                      aria-label="随机风格"
                      disabled={isGenerating}
                      onClick={() => handleRandomOne(item.key)}
                    >
                      <Dices />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="AI 优化 Prompt"
                    aria-label="AI 优化 Prompt"
                    disabled={isGenerating}
                    onClick={() => void handleGenerate(item)}
                  >
                    {isGenerating ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <WandSparkles />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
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
