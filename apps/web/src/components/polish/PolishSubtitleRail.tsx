import { Subtitles } from "lucide-react";

export function PolishSubtitleRail({ subtitle }: { subtitle?: string }) {
  const trimmed = subtitle?.trim() ?? "";

  if (!trimmed) {
    return (
      <div className="flex w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-dashed bg-card/60 px-3 py-2.5 text-[11px] text-muted-foreground md:w-52 xl:w-60">
        <Subtitles className="size-3.5 shrink-0 opacity-70" />
        <span className="italic">本镜无台词字幕</span>
      </div>
    );
  }

  return (
    <div className="flex max-h-[48vh] w-full shrink-0 flex-col gap-2 overflow-y-auto rounded-xl border bg-card/85 p-3 md:w-52 xl:w-60">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        <Subtitles className="size-3.5 shrink-0 text-primary" />
        <span>台词字幕</span>
      </div>
      <div className="space-y-2 text-xs leading-relaxed text-foreground/90">
        {trimmed.split(/\r?\n/).map((line, idx) => {
          const tsMatch = /^(\[\d+(?:\.\d+)?-\d+(?:\.\d+)?\])\s*(.*)$/.exec(
            line.trim()
          );
          if (tsMatch) {
            return (
              <div key={idx} className="space-y-0.5 break-words">
                <span className="inline-block rounded bg-muted px-1 py-px font-mono text-[10px] text-muted-foreground tabular-nums">
                  {tsMatch[1]}
                </span>
                <p>{tsMatch[2]}</p>
              </div>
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
