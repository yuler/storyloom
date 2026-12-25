import type {
  Character,
  Project,
  ProjectCastMember,
  VideoDefaults,
} from "@storyloom/shared";
import { Archive, ArchiveRestore, Settings, Trash2 } from "lucide-react";
import { ProjectInspector } from "@/components/inspector/ProjectEpisodeInspector";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

interface ProjectSettingsPageProps {
  project: Project;
  characters: Character[];
  onUpdateProject: (
    id: string,
    patch: {
      name?: string;
      stylePrefix?: string;
      styleSuffix?: string;
      defaults?: VideoDefaults;
      cast?: ProjectCastMember[];
    }
  ) => void;
  onArchiveProject: (projectId: string, archived: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
}

export function ProjectSettingsPage({
  project,
  characters,
  onUpdateProject,
  onArchiveProject,
  onDeleteProject,
}: ProjectSettingsPageProps) {
  const isArchived = Boolean(project.archivedAt);

  return (
    <div className="flex h-full flex-col bg-muted/20">
      <header className="flex h-14 shrink-0 items-center justify-between border-b bg-card px-5">
        <div className="flex items-center gap-2.5">
          <SidebarExpandButton />
          <Settings className="size-4 text-primary" />
          <h1 className="text-sm font-semibold">项目设置 · {project.name}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={() => void onArchiveProject(project.id, !isArchived)}
          >
            {isArchived ? (
              <>
                <ArchiveRestore className="size-3.5" />
                取消归档
              </>
            ) : (
              <>
                <Archive className="size-3.5" />
                归档项目
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => void onDeleteProject(project.id)}
          >
            <Trash2 className="size-3.5" />
            删除项目
          </Button>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-2xl p-6">
          <div className="rounded-xl border bg-card p-6 shadow-xs">
            <ProjectInspector
              project={project}
              characters={characters}
              onUpdateProject={onUpdateProject}
            />
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
