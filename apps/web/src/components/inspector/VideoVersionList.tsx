import { useState } from "react";
import {
  isGenerationDiscarded,
  type GenerationView,
  type QueueSnapshot,
} from "@storyloom/shared";
import {
  Archive,
  ArchiveRestore,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { generationStatusLabel } from "@/lib/generations";
import { cn } from "@/lib/utils";

type LabeledVersion = GenerationView & { label: string };

interface VideoVersionListProps {
  versions: LabeledVersion[];
  activeId?: string;
  showUploaded: boolean;
  uploadedUrl?: string;
  uploadedFilename?: string;
  queue?: QueueSnapshot;
  deletingId: string | null;
  onSelectVersion: (versionId: string) => void;
  onRemoveUploaded: () => void;
  onDeleteVersion?: (ver: LabeledVersion) => void;
  onUpdateGeneration?: (
    generationId: string,
    patch: { note?: string; discarded?: boolean }
  ) => Promise<void>;
  onAcceptAndDiscardOthers?: (generationId: string) => Promise<void>;
}

export function VideoVersionList({
  versions,
  activeId,
  showUploaded,
  uploadedUrl,
  uploadedFilename,
  queue,
  deletingId,
  onSelectVersion,
  onRemoveUploaded,
  onDeleteVersion,
  onUpdateGeneration,
  onAcceptAndDiscardOthers,
}: VideoVersionListProps) {
  const [showDiscarded, setShowDiscarded] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeVersions = versions.filter((v) => !isGenerationDiscarded(v));
  const discardedVersions = versions.filter((v) => isGenerationDiscarded(v));
  const totalCount = versions.length + (uploadedUrl ? 1 : 0);

  const renderVersionItem = (ver: LabeledVersion) => {
    const isSelected = !showUploaded && ver.id === activeId;
    const isRendering = queue?.currentGenerationId === ver.id;
    const discarded = isGenerationDiscarded(ver);
    const statusText = generationStatusLabel(ver, queue);
    const draftNote =
      noteDrafts[ver.id] !== undefined ? noteDrafts[ver.id] : (ver.note ?? "");
    const otherDiscardable = activeVersions.filter(
      (v) => v.id !== ver.id && v.status !== "running" && v.status !== "queued"
    ).length;

    return (
      <li
        key={ver.id}
        className={cn(
          "space-y-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors",
          isSelected
            ? "border-primary bg-primary/5"
            : discarded
              ? "border-dashed border-amber-500/35 bg-amber-500/5 opacity-85"
              : "border-border bg-card hover:bg-muted/40"
        )}
      >
        <div className="flex items-start gap-1.5">
          <button
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={() => onSelectVersion(ver.id)}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "font-mono text-[11px] font-semibold",
                  discarded && "line-through"
                )}
              >
                {ver.label}
              </span>
              <Badge
                variant={ver.status === "failed" ? "destructive" : "secondary"}
                className={cn(
                  "h-4 px-1.5 text-[10px]",
                  ver.status === "done" &&
                    !discarded &&
                    "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300",
                  isRendering &&
                    "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                )}
                title={ver.error ?? undefined}
              >
                {discarded ? "已作废" : ver.status === "failed" ? "失败" : statusText}
              </Badge>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-muted-foreground">
              {ver.mode && <span>{ver.mode}</span>}
              {ver.seed ? <span>seed {ver.seed}</span> : null}
              <span>
                {new Date(ver.createdAt).toLocaleTimeString("zh-CN", {
                  hour12: false,
                })}
              </span>
            </div>
            {ver.status === "failed" && ver.error && (
              <p
                className="mt-0.5 line-clamp-2 text-[10px] text-destructive"
                title={ver.error}
              >
                {ver.error}
              </p>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-0.5">
            {onUpdateGeneration && !isRendering && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={busyId === ver.id}
                title={discarded ? `恢复 ${ver.label}` : `软作废 ${ver.label}`}
                className="size-6 text-muted-foreground hover:text-amber-600"
                onClick={() => {
                  setBusyId(ver.id);
                  void onUpdateGeneration(ver.id, { discarded: !discarded }).finally(
                    () => setBusyId(null)
                  );
                }}
              >
                {discarded ? (
                  <ArchiveRestore className="size-3.5" />
                ) : (
                  <Archive className="size-3.5" />
                )}
              </Button>
            )}
            {onDeleteVersion && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isRendering || deletingId === ver.id}
                title={
                  isRendering
                    ? "正在渲染中，无法删除"
                    : `永久删除 ${ver.label}`
                }
                className="size-6 text-muted-foreground hover:text-destructive"
                onClick={() => onDeleteVersion(ver)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        </div>

        {onUpdateGeneration && (
          <Input
            value={draftNote}
            onChange={(e) =>
              setNoteDrafts((prev) => ({ ...prev, [ver.id]: e.target.value }))
            }
            onBlur={() => {
              if (draftNote !== (ver.note ?? "")) {
                void onUpdateGeneration(ver.id, { note: draftNote });
              }
            }}
            placeholder={`备注 ${ver.label}（哪里穿帮/改了啥）...`}
            className="h-6 bg-background/80 px-1.5 text-[11px]"
          />
        )}

        {onAcceptAndDiscardOthers &&
          !discarded &&
          ver.status === "done" &&
          otherDiscardable > 0 && (
            <button
              type="button"
              disabled={busyId === ver.id}
              onClick={() => {
                setBusyId(ver.id);
                void onAcceptAndDiscardOthers(ver.id).finally(() =>
                  setBusyId(null)
                );
              }}
              className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 hover:underline dark:text-emerald-300"
            >
              <CheckCheck className="size-3" />
              采纳 {ver.label} 为 OK 并作废其余 {otherDiscardable} 版
            </button>
          )}
      </li>
    );
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label className="text-xs">视频版本</Label>
        <span className="text-[11px] text-muted-foreground">
          可用 {activeVersions.length + (uploadedUrl ? 1 : 0)}
          {discardedVersions.length > 0
            ? ` · 已作废 ${discardedVersions.length}`
            : ""}
        </span>
      </div>
      {totalCount === 0 ? (
        <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
          暂无视频版本。连接分镜后点「生成」，或上传本地视频。
        </p>
      ) : (
        <div className="space-y-1.5">
          <ul className="space-y-1.5">
            {activeVersions.map(renderVersionItem)}
            {uploadedUrl && (
              <li
                className={cn(
                  "flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors",
                  showUploaded
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card hover:bg-muted/40"
                )}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => onSelectVersion("uploaded")}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold">上传视频</span>
                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                      本地
                    </Badge>
                  </div>
                  {uploadedFilename && (
                    <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                      {uploadedFilename}
                    </p>
                  )}
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="移除上传视频"
                  className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={onRemoveUploaded}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            )}
          </ul>

          {discardedVersions.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <button
                type="button"
                onClick={() => setShowDiscarded((v) => !v)}
                className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
              >
                {showDiscarded ? (
                  <ChevronDown className="size-3" />
                ) : (
                  <ChevronRight className="size-3" />
                )}
                <span>已作废版本 ({discardedVersions.length})</span>
              </button>
              {showDiscarded && (
                <ul className="space-y-1.5">
                  {discardedVersions.map(renderVersionItem)}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
