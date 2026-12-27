import {
  SUBTITLE_STYLE_PRESETS,
  type EpisodeExport,
  type GenerationView,
  type Shot,
  type SubtitleStyle,
} from "@storyloom/shared";
import { Download, Eye, Film } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SubtitleLivePreview } from "./SubtitleLivePreview";

interface StitchExportPreviewPaneProps {
  episodeName: string;
  rightTab: "preview" | "export";
  onRightTabChange: (tab: "preview" | "export") => void;
  orderedShots: Shot[];
  selectedShotId: string | null;
  onSelectShotId: (shotId: string) => void;
  subtitles: Record<string, string>;
  activeVideoByShotId: Map<string, GenerationView>;
  burnSubtitles: boolean;
  subtitleStyle: SubtitleStyle;
  defaultWidth: number;
  defaultHeight: number;
  exportInfo: EpisodeExport | null;
}

export function StitchExportPreviewPane({
  episodeName,
  rightTab,
  onRightTabChange,
  orderedShots,
  selectedShotId,
  onSelectShotId,
  subtitles,
  activeVideoByShotId,
  burnSubtitles,
  subtitleStyle,
  defaultWidth,
  defaultHeight,
  exportInfo,
}: StitchExportPreviewPaneProps) {
  return (
    <div className="flex min-h-0 flex-col gap-2.5 rounded-lg border bg-card p-3">
      <Tabs
        value={rightTab}
        onValueChange={(val) => {
          if (val === "preview" || val === "export") onRightTabChange(val);
        }}
        className="flex min-h-0 flex-1 flex-col gap-2.5"
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="preview" className="gap-1.5 text-xs">
            <Eye className="size-3.5" />
            <span>字幕预览</span>
          </TabsTrigger>
          <TabsTrigger
            value="export"
            disabled={!exportInfo}
            className="gap-1.5 text-xs"
          >
            <Film className="size-3.5" />
            <span>最新成片</span>
            {exportInfo && (
              <Badge
                variant="secondary"
                className="ml-0.5 h-4 px-1 text-[10px] font-normal"
              >
                {exportInfo.durationSec.toFixed(1)}s
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="preview"
          className="mt-0 flex min-h-0 flex-1 flex-col"
        >
          <SubtitleLivePreview
            shots={orderedShots}
            selectedShotId={selectedShotId}
            onSelectShotId={onSelectShotId}
            subtitles={subtitles}
            activeVideoByShotId={activeVideoByShotId}
            burnSubtitles={burnSubtitles}
            subtitleStyle={subtitleStyle}
            defaultWidth={defaultWidth}
            defaultHeight={defaultHeight}
          />
        </TabsContent>

        <TabsContent
          value="export"
          className="mt-0 flex min-h-0 flex-1 flex-col gap-2"
        >
          {exportInfo ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Badge variant="outline">{exportInfo.clipCount} 镜</Badge>
                <Badge variant="outline">
                  {exportInfo.durationSec.toFixed(1)}s
                </Badge>
                <Badge variant="outline">
                  {exportInfo.muteAudio ? "静音" : "含原声"}
                </Badge>
                {exportInfo.burnSubtitles && (
                  <Badge variant="outline">
                    {exportInfo.subtitleStyle
                      ? SUBTITLE_STYLE_PRESETS[exportInfo.subtitleStyle.preset]
                          .label
                      : "含硬字幕"}
                  </Badge>
                )}
              </div>
              <div className="flex min-h-[300px] flex-1 items-center justify-center overflow-hidden rounded-lg border bg-black">
                <video
                  key={exportInfo.videoAssetId}
                  src={exportInfo.videoUrl}
                  controls
                  className="max-h-full max-w-full"
                />
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
              尚未合成成片
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Persistent download bar when an export exists */}
      {exportInfo && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs">
          <span className="text-muted-foreground">
            最新成片 · {exportInfo.clipCount} 镜 /{" "}
            {exportInfo.durationSec.toFixed(1)}s
          </span>
          <div className="flex items-center gap-1.5">
            {exportInfo.srtUrl && (
              <a
                href={exportInfo.srtUrl}
                download={`${episodeName}.srt`}
                className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-muted"
              >
                <Download className="size-3" />
                下载 SRT
              </a>
            )}
            <a
              href={exportInfo.videoUrl}
              download={`${episodeName}-stitched.mp4`}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-xs text-primary-foreground hover:bg-primary/90"
            >
              <Download className="size-3" />
              下载 MP4
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
