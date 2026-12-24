import { useEffect, useState } from "react";
import {
  PORTRAIT_PRESETS,
  PORTRAIT_PROMPT_NOTE,
  buildPortraitPromptItems,
  type CharacterPromptItem,
} from "@storyloom/shared";
import { Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface CharacterPortraitPromptPickerProps {
  resetKey: string;
  selectedIds: string[];
  onSave: (items: CharacterPromptItem[]) => Promise<void>;
}

/** 定妆照风格勾选 + 折叠的只读 Prompt 预览。整体复制走底部工具栏。 */
export function CharacterPortraitPromptPicker({
  resetKey,
  selectedIds,
  onSave,
}: CharacterPortraitPromptPickerProps) {
  const [checked, setChecked] = useState<string[]>(selectedIds);
  const [expanded, setExpanded] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setChecked(selectedIds);
    // 仅在切换角色时同步，避免保存回流覆盖本地勾选
  }, [resetKey]);

  const items = buildPortraitPromptItems(checked);

  const toggle = async (id: string) => {
    const next = checked.includes(id)
      ? checked.filter((c) => c !== id)
      : [...checked, id];
    if (next.length === 0) return;
    const prev = checked;
    setChecked(next);
    setError(null);
    try {
      await onSave(buildPortraitPromptItems(next));
    } catch {
      setChecked(prev);
      setError("保存勾选失败，请重试");
    }
  };

  const copy = async (item: CharacterPromptItem) => {
    try {
      await navigator.clipboard.writeText(item.prompt);
      setCopiedKey(item.key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      setError("复制失败，请重试");
    }
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold">定妆照风格</span>
        <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">
          {checked.length} 条
        </Badge>
        <span className="text-[11px] text-muted-foreground">
          {PORTRAIT_PROMPT_NOTE}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {PORTRAIT_PRESETS.map((preset) => {
          const active = checked.includes(preset.id);
          const locked = active && checked.length === 1;
          return (
            <label
              key={preset.id}
              className={`flex items-center gap-1.5 text-xs ${locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}
              title={locked ? "至少保留一个风格" : undefined}
            >
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                checked={active}
                disabled={locked}
                onChange={() => void toggle(preset.id)}
              />
              {preset.label}
            </label>
          );
        })}
      </div>

      <div>
        <button
          type="button"
          className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? (
            <ChevronDown className="size-3.5" />
          ) : (
            <ChevronRight className="size-3.5" />
          )}
          {expanded ? "收起" : "查看"}提示词
        </button>

        {expanded && (
          <div className="mt-2 space-y-2">
            {items.map((item, idx) => (
              <div key={item.key} className="rounded-md border bg-card p-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium">
                    #{idx + 1} {item.label}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 gap-1 px-2 text-[11px]"
                    onClick={() => void copy(item)}
                  >
                    {copiedKey === item.key ? (
                      <Check className="size-3" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                    {copiedKey === item.key ? "已复制" : "复制"}
                  </Button>
                </div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {item.prompt}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && <p className="text-[11px] text-destructive">{error}</p>}
      <p className="text-[11px] text-muted-foreground">
        勾选需要的风格，在底部工具栏「一键复制所有 Prompt」整体复制。
      </p>
    </div>
  );
}
