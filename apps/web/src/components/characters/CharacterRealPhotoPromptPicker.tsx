import { useEffect, useState } from "react";
import {
  DEFAULT_REAL_PHOTO_PRESET_IDS,
  REAL_PHOTO_PRESETS,
  REAL_PHOTO_PROMPT_NOTE,
  buildRealPhotoPromptItems,
  buildSingleRealPhotoCopyText,
  resolveCharacterRealPhotoState,
  type Character,
  type CharacterPromptItem,
} from "@storyloom/shared";
import { Check, ChevronDown, ChevronRight, Copy, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface CharacterRealPhotoPromptPickerProps {
  character: Character;
  onSave: (items: CharacterPromptItem[]) => Promise<void>;
}

/** 真实照片视角预设勾选（或展示自定义 Prompt）+ 折叠只读 Prompt 预览。 */
export function CharacterRealPhotoPromptPicker({
  character,
  onSave,
}: CharacterRealPhotoPromptPickerProps) {
  const resolved = resolveCharacterRealPhotoState(character);
  const [checked, setChecked] = useState<string[]>(resolved.selectedPresetIds);
  const [expanded, setExpanded] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setChecked(resolveCharacterRealPhotoState(character).selectedPresetIds);
    // 仅在切换角色或自定义态变化时同步，避免保存回流覆盖本地勾选
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character.id, resolved.isCustom]);

  const items = resolved.isCustom
    ? resolved.items
    : buildRealPhotoPromptItems(checked);

  const toggle = async (id: string) => {
    const next = checked.includes(id)
      ? checked.filter((c) => c !== id)
      : [...checked, id];
    if (next.length === 0) return;
    const prev = checked;
    setChecked(next);
    setError(null);
    try {
      await onSave(buildRealPhotoPromptItems(next));
    } catch {
      setChecked(prev);
      setError("保存勾选失败，请重试");
    }
  };

  const resetToPresets = async () => {
    setResetting(true);
    setError(null);
    try {
      const defaults = buildRealPhotoPromptItems(DEFAULT_REAL_PHOTO_PRESET_IDS);
      await onSave(defaults);
      setChecked([...DEFAULT_REAL_PHOTO_PRESET_IDS]);
    } catch {
      setError("切回内置预设失败，请重试");
    } finally {
      setResetting(false);
    }
  };

  const copy = async (item: CharacterPromptItem) => {
    try {
      await navigator.clipboard.writeText(
        buildSingleRealPhotoCopyText(character, item.prompt)
      );
      setCopiedKey(item.key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      setError("复制失败，请重试");
    }
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">真实照片提示词</span>
          <Badge
            variant="secondary"
            className="h-4 px-1.5 text-[10px] font-normal"
          >
            {resolved.isCustom ? `自定义 · ${items.length} 条` : `${items.length} 条`}
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            {REAL_PHOTO_PROMPT_NOTE}
          </span>
        </div>

        {resolved.isCustom && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={resetting}
            onClick={() => void resetToPresets()}
            className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="size-3" />
            切回内置预设
          </Button>
        )}
      </div>

      {!resolved.isCustom && (
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {REAL_PHOTO_PRESETS.map((preset) => {
            const active = checked.includes(preset.id);
            const locked = active && checked.length === 1;
            return (
              <label
                key={preset.id}
                className={`flex items-center gap-1.5 text-xs ${locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}
                title={locked ? "至少保留一个视角" : undefined}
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
      )}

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
                    title="复制角色基本信息与该条真实照片提示词"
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
        {resolved.isCustom
          ? "当前使用自定义真实照片提示词（由 CLI / AI 写入）；尚未上传真实照片时，底部「一键复制所有 Prompt」会自动包含。"
          : "尚未上传真实照片时，底部「一键复制所有 Prompt」会自动打包所选提示词；已有真实照片时也可展开单条复制补生。"}
      </p>
    </div>
  );
}
