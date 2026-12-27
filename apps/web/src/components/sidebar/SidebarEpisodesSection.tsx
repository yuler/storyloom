import { useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { InlineRename } from "@/components/InlineRename";
import { Button } from "@/components/ui/button";
import type { ProjectWithEpisodes } from "@/lib/api";

interface SidebarEpisodesSectionProps {
  project: ProjectWithEpisodes;
  isEpisodeSection: boolean;
  activeEpisodeId: string | null;
  onImportClick: () => void;
  onCreateEpisodeClick: () => void;
  onSelectEpisode: (projectId: string, episodeId: string) => void;
  onUpdateEpisode: (id: string, patch: { name?: string }) => void;
  onExportEpisode: (episodeId: string, episodeName: string) => void;
  onArchiveEpisode: (episodeId: string, archived: boolean) => Promise<void>;
  onDeleteEpisode: (episodeId: string) => Promise<void>;
}

export function SidebarEpisodesSection({
  project,
  isEpisodeSection,
  activeEpisodeId,
  onImportClick,
  onCreateEpisodeClick,
  onSelectEpisode,
  onUpdateEpisode,
  onExportEpisode,
  onArchiveEpisode,
  onDeleteEpisode,
}: SidebarEpisodesSectionProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [showArchivedEpisodes, setShowArchivedEpisodes] = useState(false);

  const activeEpisodes = useMemo(
    () => (project.episodes ?? []).filter((ep) => !ep.archivedAt),
    [project.episodes]
  );
  const archivedEpisodes = useMemo(
    () => (project.episodes ?? []).filter((ep) => ep.archivedAt),
    [project.episodes]
  );

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
        <span>分集 · {activeEpisodes.length}</span>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            title="从分集包 (.zip) 导入"
            onClick={onImportClick}
          >
            <Upload className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="新建分集"
            onClick={onCreateEpisodeClick}
          >
            <Plus className="size-3.5" />
          </Button>
        </div>
      </div>

      {activeEpisodes.length === 0 && (
        <p className="px-2 py-3 text-xs text-muted-foreground">
          暂无分集，点击右上角 + 新建
        </p>
      )}

      {activeEpisodes.map((ep) => {
        const isActive = isEpisodeSection && ep.id === activeEpisodeId;
        return (
          <div
            key={ep.id}
            className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-[13px] ${
              isActive
                ? "bg-accent font-semibold text-primary"
                : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
            }`}
          >
            <InlineRename
              value={ep.name}
              editing={renamingId === ep.id}
              onEditingChange={(v) => setRenamingId(v ? ep.id : null)}
              onCommit={(name) => onUpdateEpisode(ep.id, { name })}
            >
              <button
                type="button"
                onClick={() => onSelectEpisode(project.id, ep.id)}
                onDoubleClick={() => setRenamingId(ep.id)}
                title={ep.name}
                className="flex-1 truncate text-left"
              >
                {ep.name}
              </button>
            </InlineRename>
            <button
              type="button"
              onClick={() => onExportEpisode(ep.id, ep.name)}
              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
              title="导出分集包 (.zip)"
            >
              <Download className="size-3" />
            </button>
            <button
              type="button"
              onClick={() => setRenamingId(ep.id)}
              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
              title="重命名分集"
            >
              <Pencil className="size-3" />
            </button>
            <button
              type="button"
              onClick={() => void onArchiveEpisode(ep.id, true)}
              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-foreground"
              title="归档分集"
            >
              <Archive className="size-3" />
            </button>
            <button
              type="button"
              onClick={() => void onDeleteEpisode(ep.id)}
              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-muted-foreground hover:text-destructive"
              title="删除分集"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        );
      })}

      {archivedEpisodes.length > 0 && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowArchivedEpisodes((v) => !v)}
            className="flex w-full items-center gap-1 px-1 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            {showArchivedEpisodes ? (
              <ChevronDown className="size-3" />
            ) : (
              <ChevronRight className="size-3" />
            )}
            已归档 · {archivedEpisodes.length}
          </button>
          {showArchivedEpisodes &&
            archivedEpisodes.map((ep) => {
              const isActive = isEpisodeSection && ep.id === activeEpisodeId;
              return (
                <div
                  key={ep.id}
                  className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-[13px] ${
                    isActive
                      ? "bg-accent font-semibold text-primary"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectEpisode(project.id, ep.id)}
                    title={ep.name}
                    className="flex-1 truncate text-left"
                  >
                    {ep.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onArchiveEpisode(ep.id, false)}
                    className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground"
                    title="取消归档"
                  >
                    <ArchiveRestore className="size-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteEpisode(ep.id)}
                    className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-destructive"
                    title="删除分集"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
