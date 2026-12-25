import type { Project } from "@storyloom/shared";
import { ProjectAssetsView } from "@/components/ProjectAssetsView";
import { Dialog, DialogContent } from "@/components/ui/dialog";

interface ProjectAssetsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project | null;
}

export function ProjectAssetsDialog({
  open,
  onOpenChange,
  project,
}: ProjectAssetsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[82vh] flex-col gap-0 p-0 sm:max-w-6xl">
        {project && (
          <ProjectAssetsView
            project={project}
            enabled={open}
            variant="dialog"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
