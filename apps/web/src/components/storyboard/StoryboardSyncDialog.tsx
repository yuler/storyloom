import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface StoryboardSyncDialogProps {
  open: boolean;
  existingCanvasShotCount: number;
  onOpenChange: (open: boolean) => void;
  onConfirm: (mode: "replace" | "append") => void;
}

export function StoryboardSyncDialog({
  open,
  existingCanvasShotCount,
  onOpenChange,
  onConfirm,
}: StoryboardSyncDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>同步分镜到画布</DialogTitle>
          <DialogDescription>
            当前画布中已有 {existingCanvasShotCount} 个分镜节点。请选择同步方式（替换时，已有视频的分镜保留，漏掉的分镜会补插入）：
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onConfirm("append")}
          >
            追加到画布末尾
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => onConfirm("replace")}
          >
            替换现有画布
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
