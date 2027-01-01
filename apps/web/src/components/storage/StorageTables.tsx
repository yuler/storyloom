import { useState } from "react";
import type {
  StorageCharacterItem,
  StorageEpisodeItem,
  StorageOrphanAssetItem,
  StorageProjectItem,
  StorageShotItem,
} from "@storyloom/shared";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatBytes, formatShortDate } from "./storageFormat";

export function ProjectsStorageTable({
  projects,
  onSelectProject,
}: {
  projects: StorageProjectItem[];
  onSelectProject: (projectId: string) => void;
}) {
  if (projects.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-muted-foreground">
        暂无符合条件的项目存储记录
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b bg-muted/30 text-left text-[11px] text-muted-foreground">
            <th className="whitespace-nowrap px-3 py-2 font-medium first:pl-4">项目</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">分集</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">当前视频</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">历史版本</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">已废弃</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">图/片/素材</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">可释放</th>
            <th className="whitespace-nowrap px-3 py-2 text-right font-medium last:pr-4">总占用</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {projects.map((p) => {
            const otherBytes =
              p.imageBytes + p.stitchedExportBytes + p.projectAssetBytes;
            return (
              <tr
                key={p.projectId}
                onClick={() => onSelectProject(p.projectId)}
                className="cursor-pointer transition-colors hover:bg-muted/40"
              >
                <td className="px-3 py-2 pl-4 font-medium">
                  <div className="flex items-center gap-1.5">
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{p.projectName}</span>
                    {p.archivedAt && (
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        已归档
                      </Badge>
                    )}
                  </div>
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-muted-foreground">
                  {p.episodeCount}
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                  {formatBytes(p.currentVideoBytes)}
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-amber-600 dark:text-amber-400">
                  {p.historicalVideoBytes > 0
                    ? `${formatBytes(p.historicalVideoBytes)} (${p.historicalVideoCount})`
                    : "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-rose-600 dark:text-rose-400">
                  {p.discardedVideoBytes > 0
                    ? `${formatBytes(p.discardedVideoBytes)} (${p.discardedVideoCount})`
                    : "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-muted-foreground">
                  {formatBytes(otherBytes)}
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums text-amber-600 dark:text-amber-400">
                  {p.reclaimableBytes > 0 ? formatBytes(p.reclaimableBytes) : "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2 pr-4 text-right font-semibold tabular-nums">
                  {formatBytes(p.totalBytes)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function EpisodesStorageTable({
  episodes,
  onSelectEpisode,
}: {
  episodes: StorageEpisodeItem[];
  onSelectEpisode: (episodeId: string) => void;
}) {
  if (episodes.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-muted-foreground">
        该项目下暂无符合条件的分集
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b bg-muted/30 text-left text-[11px] text-muted-foreground">
            <th className="whitespace-nowrap px-3 py-2 pl-4 font-medium">分集</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">镜头</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">当前视频</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">历史版本</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">已废弃</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">拼接成片</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">图片</th>
            <th className="whitespace-nowrap px-3 py-2 pr-4 text-right font-medium">总占用</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {episodes.map((ep) => (
            <tr
              key={ep.episodeId}
              onClick={() => onSelectEpisode(ep.episodeId)}
              className="cursor-pointer transition-colors hover:bg-muted/40"
            >
              <td className="px-3 py-2 pl-4 font-medium">
                <div className="flex items-center gap-1.5">
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{ep.episodeName}</span>
                  {ep.archivedAt && (
                    <Badge variant="secondary" className="shrink-0 text-[10px]">
                      已归档
                    </Badge>
                  )}
                </div>
              </td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-muted-foreground">
                {ep.shotCount}
              </td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                {formatBytes(ep.currentVideoBytes)}
              </td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-amber-600 dark:text-amber-400">
                {ep.historicalVideoBytes > 0
                  ? `${formatBytes(ep.historicalVideoBytes)} (${ep.historicalVideoCount})`
                  : "—"}
              </td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-rose-600 dark:text-rose-400">
                {ep.discardedVideoBytes > 0
                  ? `${formatBytes(ep.discardedVideoBytes)} (${ep.discardedVideoCount})`
                  : "—"}
              </td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-sky-600 dark:text-sky-400">
                {ep.stitchedExportBytes > 0
                  ? formatBytes(ep.stitchedExportBytes)
                  : "—"}
              </td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-muted-foreground">
                {ep.imageBytes > 0 ? formatBytes(ep.imageBytes) : "—"}
              </td>
              <td className="whitespace-nowrap px-3 py-2 pr-4 text-right font-semibold tabular-nums">
                {formatBytes(ep.totalBytes)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ShotsStorageTable({ shots }: { shots: StorageShotItem[] }) {
  const [expandedShotId, setExpandedShotId] = useState<string | null>(null);

  if (shots.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-muted-foreground">
        该分集下暂无符合条件的镜头存储记录
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b bg-muted/30 text-left text-[11px] text-muted-foreground">
            <th className="whitespace-nowrap px-3 py-2 pl-4 font-medium">镜头</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">版本数</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">当前视频</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">历史版本</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">已废弃</th>
            <th className="whitespace-nowrap px-2.5 py-2 text-right font-medium">关键帧图</th>
            <th className="whitespace-nowrap px-3 py-2 pr-4 text-right font-medium">总占用</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {shots.map((shot) => {
            const expanded = expandedShotId === shot.shotId;
            return (
              <>
                <tr
                  key={shot.shotId}
                  onClick={() =>
                    setExpandedShotId(expanded ? null : shot.shotId)
                  }
                  className="cursor-pointer transition-colors hover:bg-muted/40"
                >
                  <td className="px-4 py-2.5 font-medium">
                    <div className="flex items-center gap-1.5">
                      {shot.versions.length > 0 ? (
                        expanded ? (
                          <ChevronDown className="size-3.5 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="size-3.5 text-muted-foreground" />
                        )
                      ) : (
                        <span className="inline-block w-3.5" />
                      )}
                      <span>{shot.shotName}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                    {shot.versions.length}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {shot.currentVideoBytes > 0
                      ? formatBytes(shot.currentVideoBytes)
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-amber-600 dark:text-amber-400">
                    {shot.historicalVideoBytes > 0
                      ? `${formatBytes(shot.historicalVideoBytes)} (${shot.historicalVideoCount})`
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">
                    {shot.discardedVideoBytes > 0
                      ? `${formatBytes(shot.discardedVideoBytes)} (${shot.discardedVideoCount})`
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                    {shot.imageBytes > 0 ? formatBytes(shot.imageBytes) : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                    {formatBytes(shot.totalBytes)}
                  </td>
                </tr>
                {expanded && shot.versions.length > 0 && (
                  <tr key={`${shot.shotId}-versions`} className="bg-muted/20">
                    <td colSpan={7} className="px-8 py-2">
                      <div className="space-y-1">
                        {shot.versions.map((v) => (
                          <div
                            key={v.generationId}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="flex items-center gap-2">
                              <Badge
                                variant={
                                  v.status === "current"
                                    ? "default"
                                    : v.status === "discarded"
                                      ? "destructive"
                                      : "secondary"
                                }
                                className="text-[10px]"
                              >
                                {v.status === "current"
                                  ? "当前采用"
                                  : v.status === "discarded"
                                    ? "已废弃"
                                    : "历史版本"}
                              </Badge>
                              <span className="font-mono text-muted-foreground">
                                {v.filename}
                              </span>
                            </div>
                            <div className="flex items-center gap-4 tabular-nums text-muted-foreground">
                              <span>{formatShortDate(v.createdAt)}</span>
                              <span className="w-16 text-right font-medium text-foreground">
                                {formatBytes(v.size)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                )}
              </>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CharactersStorageTable({
  characters,
  onOpenCharacter,
}: {
  characters: StorageCharacterItem[];
  onOpenCharacter: (characterId: string) => void;
}) {
  if (characters.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-muted-foreground">
        暂无全局角色存储记录
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b bg-muted/30 text-left text-[11px] text-muted-foreground">
            <th className="px-4 py-2.5 font-medium">角色名称</th>
            <th className="px-3 py-2.5 font-medium">引用项目</th>
            <th className="px-3 py-2.5 text-right font-medium">图片数</th>
            <th className="px-4 py-2.5 text-right font-medium">占用空间</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {characters.map((ch) => (
            <tr
              key={ch.characterId}
              onClick={() => onOpenCharacter(ch.characterId)}
              className="cursor-pointer transition-colors hover:bg-muted/40"
            >
              <td className="px-4 py-2.5 font-medium">{ch.characterName}</td>
              <td className="px-3 py-2.5">
                {ch.unused ? (
                  <Badge variant="outline" className="text-[10px] text-muted-foreground">
                    未被任何项目使用
                  </Badge>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {ch.usedByProjects.map((p) => (
                      <Badge
                        key={p.projectId}
                        variant="secondary"
                        className="text-[10px]"
                      >
                        {p.projectName}
                      </Badge>
                    ))}
                  </div>
                )}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                {ch.fileCount}
              </td>
              <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                {formatBytes(ch.totalBytes)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OrphansStorageTable({
  orphans,
}: {
  orphans: StorageOrphanAssetItem[];
}) {
  if (orphans.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-muted-foreground">
        未发现孤立资源，存储很干净
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b bg-muted/30 text-left text-[11px] text-muted-foreground">
            <th className="px-4 py-2.5 font-medium">类型</th>
            <th className="px-3 py-2.5 font-medium">文件名 / 路径</th>
            <th className="px-3 py-2.5 text-right font-medium">时间</th>
            <th className="px-4 py-2.5 text-right font-medium">大小</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {orphans.map((o) => (
            <tr key={`${o.kind}:${o.relPath}`}>
              <td className="px-4 py-2.5">
                <Badge
                  variant={o.kind === "db" ? "secondary" : "destructive"}
                  className="text-[10px]"
                >
                  {o.kind === "db" ? "库内无引用" : "存储残留"}
                </Badge>
              </td>
              <td className="px-3 py-2.5 font-mono text-[11px]">
                {o.filename}
                {o.relPath !== o.filename && (
                  <span className="ml-2 text-muted-foreground">
                    ({o.relPath})
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                {formatShortDate(o.createdAt)}
              </td>
              <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                {formatBytes(o.size)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
