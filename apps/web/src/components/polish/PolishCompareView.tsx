import type { RefObject } from "react";
import { describeAspectRatio, type GenerationView } from "@storyloom/shared";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type LabeledVersion = GenerationView & { label: string };

interface PolishCompareViewProps {
  playableVersions: LabeledVersion[];
  leftVer: LabeledVersion;
  rightVer: LabeledVersion;
  leftVideoRef: RefObject<HTMLVideoElement | null>;
  rightVideoRef: RefObject<HTMLVideoElement | null>;
  posterUrl?: string;
  aspectRatio: { width: number; height: number };
  syncPlaying: boolean;
  onToggleSyncPlayback: () => void;
  onSyncEnded: () => void;
  onPickLeft: (id: string) => void;
  onPickRight: (id: string) => void;
  onSelectActiveVersion: (id: string) => void;
}

export function PolishCompareView({
  playableVersions,
  leftVer,
  rightVer,
  leftVideoRef,
  rightVideoRef,
  posterUrl,
  aspectRatio,
  syncPlaying,
  onToggleSyncPlayback,
  onSyncEnded,
  onPickLeft,
  onPickRight,
  onSelectActiveVersion,
}: PolishCompareViewProps) {
  const { orientation } = describeAspectRatio(
    aspectRatio.width,
    aspectRatio.height
  );

  const panes = [
    {
      side: "旧版 / 对照",
      ver: leftVer,
      ref: leftVideoRef,
      onPick: onPickLeft,
    },
    {
      side: "新版 / 候选",
      ver: rightVer,
      ref: rightVideoRef,
      onPick: onPickRight,
    },
  ];

  const isPortrait = orientation === "portrait";

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5",
        isPortrait ? "items-center" : "w-full max-w-5xl"
      )}
    >
      <div className="flex items-center justify-center">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onToggleSyncPlayback}
          className="h-7 gap-1.5 text-xs"
        >
          {syncPlaying ? (
            <Pause className="size-3.5" />
          ) : (
            <Play className="size-3.5 fill-current" />
          )}
          {syncPlaying ? "暂停对比播放" : "双屏同步播放（不循环）"}
        </Button>
      </div>
      <div
        className={cn(
          isPortrait
            ? "flex flex-wrap items-start justify-center gap-3"
            : "grid w-full grid-cols-1 gap-3 md:grid-cols-2"
        )}
      >
        {panes.map((pane) => (
          <div
            key={pane.side}
            className={cn(
              "flex flex-col gap-1.5 rounded-xl border bg-card p-2.5 shadow-xs",
              isPortrait && "w-fit max-w-full"
            )}
          >
            <div
              className={cn(
                "flex items-center justify-between gap-2",
                isPortrait && "w-0 min-w-full"
              )}
            >
              <span className="truncate text-[11px] font-medium text-muted-foreground">
                {pane.side}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                {playableVersions.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => pane.onPick(v.id)}
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[10px]",
                      pane.ver.id === v.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {v.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onSelectActiveVersion(pane.ver.id)}
                  className="ml-1 text-[10px] font-medium text-primary hover:underline"
                >
                  设为当前
                </button>
              </div>
            </div>
            <div className="flex justify-center">
              <div
                style={{
                  aspectRatio: `${aspectRatio.width} / ${aspectRatio.height}`,
                }}
                className={cn(
                  "overflow-hidden rounded-lg bg-zinc-950",
                  isPortrait ? "h-[50vh] max-w-full" : "max-h-[50vh] w-full"
                )}
              >
                <video
                  ref={pane.ref}
                  key={pane.ver.assetUrl}
                  src={pane.ver.assetUrl!}
                  poster={posterUrl}
                  controls
                  preload="metadata"
                  onEnded={onSyncEnded}
                  className="size-full object-contain"
                />
              </div>
            </div>
            <div
              className={cn(
                "flex items-center justify-between gap-2 text-[10px] text-muted-foreground",
                isPortrait && "w-0 min-w-full"
              )}
            >
              <span className="shrink-0">
                {pane.ver.mode} · seed {pane.ver.seed}
              </span>
              <span className="truncate" title={pane.ver.note || undefined}>
                {pane.ver.note?.trim() ? `备注：${pane.ver.note}` : "无版本备注"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
