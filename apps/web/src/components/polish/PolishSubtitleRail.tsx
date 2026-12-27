import { Subtitles } from "lucide-react";

export function PolishSubtitleRail({ subtitle }: { subtitle?: string }) {
  const trimmed = subtitle?.trim() ?? "";

  if (!trimmed) {
    return (
      <div className="flex w-full max-w-xl items-center justify-center gap-1.5 rounded-lg border border-dashed bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
        <Subtitles className="size-3 shrink-0 opacity-70" />
        <span className="italic">本镜无台词字幕</span>
      </div>
    );
  }

  return (
    <div className="flex max-h-24 w-full max-w-xl items-start gap-2 overflow-y-auto rounded-lg border bg-card/85 px-3 py-2">
      <Subtitles className="mt-0.5 size-3.5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 space-y-1 text-xs leading-relaxed text-foreground/90">
        {trimmed.split(/\r?\n/).map((line, idx) => {
          const tsMatch = /^(\[\d+(?:\.\d+)?-\d+(?:\.\d+)?\])\s*(.*)$/.exec(
            line.trim()
          );
          if (tsMatch) {
            return (
              <p key={idx} className="break-words">
                <span className="mr-1.5 inline-block rounded bg-muted px-1 py-px font-mono text-[10px] text-muted-foreground tabular-nums">
                  {tsMatch[1]}
                </span>
                <span>{tsMatch[2]}</span>
              </p>
            );
          }
          return (
            <p key={idx} className="whitespace-pre-wrap break-words">
              {line}
            </p>
          );
        })}
      </div>
    </div>
  );
}
