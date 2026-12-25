import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronsUpDown,
  FolderKanban,
  Plus,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import type { ProjectWithEpisodes } from "@/lib/api";

interface ProjectSwitcherProps {
  projects: ProjectWithEpisodes[];
  activeProject: ProjectWithEpisodes | null;
  isLobbyActive: boolean;
  onSelectProject: (projectId: string) => void;
  onOpenLobby: () => void;
  onOpenCreateProject: () => void;
}

export function ProjectSwitcher({
  projects,
  activeProject,
  isLobbyActive,
  onSelectProject,
  onOpenLobby,
  onOpenCreateProject,
}: ProjectSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeProjects = projects.filter((p) => !p.archivedAt);
  const archivedCount = projects.length - activeProjects.length;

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
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0 border-b px-2.5 py-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={activeProject ? `切换项目（当前：${activeProject.name}）` : "选择项目"}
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
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div className="absolute left-2 right-2 top-full z-50 mt-1 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg">
          <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            切换项目 · {activeProjects.length}
          </div>
          <div className="max-h-64 overflow-y-auto px-1.5 pb-1.5">
            {activeProjects.length === 0 ? (
              <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                暂无活跃项目
              </div>
            ) : (
              activeProjects.map((project) => {
                const isCurrent =
                  !isLobbyActive && activeProject?.id === project.id;
                const epCount = project.episodes.filter(
                  (e) => !e.archivedAt
                ).length;
                return (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSelectProject(project.id);
                    }}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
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
                    {isCurrent && (
                      <Check className="size-3.5 shrink-0 text-primary" />
                    )}
                  </button>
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
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
