import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronsUpDown,
  FolderKanban,
  GripVertical,
  Plus,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/hooks/useHotkeys";
import {
  subscribeProjectSwitcherClose,
  subscribeProjectSwitcherOpen,
} from "@/hooks/useShortcutStore";
import type { ProjectWithEpisodes } from "@/lib/api";
import { moveId } from "@/lib/reorder";

interface ProjectSwitcherProps {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  isLobbyActive: boolean;
  onSelectProject: (projectId: string) => void;
  onOpenLobby: () => void;
  onOpenCreateProject: () => void;
  onReorderProjects?: (ids: string[]) => void;
}

export function ProjectSwitcher({
  projects,
  activeProject,
  isLobbyActive,
  onSelectProject,
  onOpenLobby,
  onOpenCreateProject,
  onReorderProjects,
}: ProjectSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeProjects = projects.filter((p) => !p.archivedAt);
  const archivedCount = projects.length - activeProjects.length;

  const endDrag = () => {
    setDragId(null);
    setDrop(null);
  };

  useEffect(() => {
    const unsubOpen = subscribeProjectSwitcherOpen(() => {
      setOpen(true);
    });
    const unsubClose = subscribeProjectSwitcherClose(() => {
      setOpen(false);
    });
    return () => {
      unsubOpen();
      unsubClose();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  useHotkeys(
    [
      {
        key: "Escape",
        allowInInput: true,
        preventDefault: true,
        handler: () => setOpen(false),
      },
    ],
    { scope: "dialog", enabled: open }
  );

  return (
    <div ref={containerRef} className="relative shrink-0 border-b px-2.5 py-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={
          activeProject
            ? `切换项目（当前：${activeProject.name}）`
            : "选择项目"
        }
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/80"
      >
        <BrandMark className="size-7 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold leading-tight">
            {activeProject ? activeProject.name : "Storyloom"}
          </div>
          <div className="truncate text-[10px] text-muted-foreground">
            {activeProject
              ? `${activeProject.episodes.filter((e) => !e.archivedAt).length} 集 · ${(activeProject.cast ?? []).length} 角色`
              : "选择或新建项目"}
          </div>
        </div>
        <ShortcutKbd keys={["G", "P"]} className="hidden xl:inline-flex" />
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div className="absolute left-2 right-2 top-full z-50 mt-1 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg">
          <div className="flex items-center justify-between px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>切换项目 · {activeProjects.length}</span>
            {activeProjects.length > 1 && onReorderProjects && (
              <span className="font-normal normal-case text-muted-foreground/70">
                可拖拽排序
              </span>
            )}
          </div>
          <div className="max-h-64 overflow-y-auto px-1.5 pb-1.5">
            {activeProjects.length === 0 ? (
              <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                暂无活跃项目
              </div>
            ) : (
              activeProjects.map((project, index) => {
                const isCurrent =
                  !isLobbyActive && activeProject?.id === project.id;
                const epCount = project.episodes.filter(
                  (e) => !e.archivedAt
                ).length;
                const canDrag =
                  Boolean(onReorderProjects) && activeProjects.length > 1;
                return (
                  <div
                    key={project.id}
                    draggable={canDrag}
                    onDragStart={(e) => {
                      if (!canDrag) return;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", project.id);
                      setDragId(project.id);
                    }}
                    onDragOver={(e) => {
                      if (!dragId || dragId === project.id) return;
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const after = e.clientY > rect.top + rect.height / 2;
                      if (drop?.id !== project.id || drop.after !== after) {
                        setDrop({ id: project.id, after });
                      }
                    }}
                    onDrop={(e) => {
                      if (!dragId || !drop || !onReorderProjects) return;
                      e.preventDefault();
                      const ids = activeProjects.map((p) => p.id);
                      const next = moveId(ids, dragId, drop.id, drop.after);
                      if (next.some((id, i) => id !== ids[i])) {
                        onReorderProjects(next);
                      }
                      endDrag();
                    }}
                    onDragEnd={endDrag}
                    className={`flex items-center rounded-md transition-colors ${
                      dragId === project.id ? "opacity-40" : ""
                    } ${
                      drop?.id === project.id
                        ? drop.after
                          ? "border-b-2 border-b-primary"
                          : "border-t-2 border-t-primary"
                        : ""
                    }`}
                  >
                    {canDrag && (
                      <span
                        className="cursor-grab pl-1 text-muted-foreground/50 hover:text-muted-foreground active:cursor-grabbing"
                        title="拖拽调整项目顺序"
                      >
                        <GripVertical className="size-3" />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onSelectProject(project.id);
                      }}
                      className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-xs transition-colors ${
                        isCurrent
                          ? "bg-accent font-medium text-primary"
                          : "hover:bg-muted/70"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {project.name}
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {epCount} 集
                      </span>
                      {index < 9 && (
                        <ShortcutKbd keys={`ctrl+shift+${index + 1}`} />
                      )}
                      {isCurrent && (
                        <Check className="size-3.5 shrink-0 text-primary" />
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="space-y-0.5 border-t bg-muted/20 p-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenCreateProject();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-primary hover:bg-accent"
            >
              <Plus className="size-3.5" />
              新建项目
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenLobby();
              }}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                isLobbyActive
                  ? "bg-accent font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              }`}
            >
              <FolderKanban className="size-3.5" />
              <span className="flex-1 text-left">全部项目</span>
              {archivedCount > 0 && (
                <span className="text-[10px] text-muted-foreground">
                  含 {archivedCount} 归档
                </span>
              )}
              <ShortcutKbd keys={["G", "H"]} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
