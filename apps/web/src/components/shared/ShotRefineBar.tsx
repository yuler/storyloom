import { useState } from "react";
import type { ShotRefineTarget } from "@storyloom/shared";
import { Loader2, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ShotRefineBarProps {
  disabled?: boolean;
  hideImageTarget?: boolean;
  compact?: boolean;
  onRefine: (target: ShotRefineTarget, instruction: string) => Promise<void>;
}

const TARGET_LABELS: Array<{
  target: ShotRefineTarget;
  label: string;
  title: string;
}> = [
  {
    target: "imagePrompt",
    label: "首帧 (Gemini)",
    title: "按 Google Gemini 首帧图规范定向优化",
  },
  {
    target: "videoPrompt",
    label: "视频 (H3)",
    title: "按 MiniMax H3 音视频规范定向优化",
  },
  {
    target: "subtitle",
    label: "字幕",
    title: "优化台词与镜内多行时间戳（[0.2-3.8] 格式）",
  },
  {
    target: "all",
    label: "全镜联动",
    title: "同步优化首帧、视频与字幕保持一致",
  },
];

export function ShotRefineBar({
  disabled = false,
  hideImageTarget = false,
  compact = false,
  onRefine,
}: ShotRefineBarProps) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [busyTarget, setBusyTarget] = useState<ShotRefineTarget | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visibleTargets = hideImageTarget
    ? TARGET_LABELS.filter((t) => t.target !== "imagePrompt")
    : TARGET_LABELS;

  const run = async (target: ShotRefineTarget) => {
    if (disabled || busyTarget) return;
    setBusyTarget(target);
    setError(null);
    try {
      await onRefine(target, instruction.trim());
      setInstruction("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 定向优化失败");
    } finally {
      setBusyTarget(null);
    }
  };

  if (!open) {
    return (
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          title={
            disabled
              ? "未配置文本模型 API Key"
              : "展开单镜 AI 定向优化（Gemini 首帧 / MiniMax H3 视频 / 字幕）"
          }
          className="inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground transition hover:border-primary/50 hover:text-primary disabled:opacity-50"
        >
          <Wand2 className="size-3" />
          <span>AI 定向优化</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 rounded-md border border-primary/25 bg-primary/5 p-2">
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 text-[11px] font-medium text-primary">
          <Sparkles className="size-3" />
          AI 定向优化
        </span>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="text-[10px] text-muted-foreground hover:text-foreground"
        >
          收起
        </button>
      </div>

      <Input
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        placeholder="可选修改指令（如：拉近过肩特写 / 语气更搞笑 / 拆成两段时间戳）"
        disabled={Boolean(busyTarget)}
        className="h-7 bg-background text-xs"
      />

      <div className={`flex flex-wrap gap-1 ${compact ? "" : "pt-0.5"}`}>
        {visibleTargets.map((item) => {
          const isBusy = busyTarget === item.target;
          return (
            <Button
              key={item.target}
              type="button"
              size="sm"
              variant={item.target === "all" ? "default" : "outline"}
              disabled={disabled || Boolean(busyTarget)}
              title={item.title}
              onClick={() => void run(item.target)}
              className="h-6 gap-1 px-2 text-[11px]"
            >
              {isBusy ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-2.5" />
              )}
              {item.label}
            </Button>
          );
        })}
      </div>

      {error && (
        <p className="text-[11px] text-destructive">{error}</p>
      )}
    </div>
  );
}
