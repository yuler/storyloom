import { Subtitles } from "lucide-react";

export function PolishSubtitleRail({ subtitle }: { subtitle?: string }) {
  const trimmed = subtitle?.trim() ?? "";
  return (
    <div className="flex max-h-[48vh] flex-col gap-2 overflow-y-auto rounded-xl border bg-card/85 p-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
        <Subtitles className="size-3.5 shrink-0 text-primary" />
        <span>台词字幕</span>
      </div>
      {trimmed ? (
        <div className="space-y-1.5 text-xs leading-relaxed text-foreground/90">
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
      ) : (
        <p className="text-[11px] italic text-muted-foreground">本镜无台词字幕</p>
      )}
    </div>
  );
}
