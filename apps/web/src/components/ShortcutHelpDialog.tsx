import { useState } from "react";
import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { hasOpenModalDialog, useHotkeys } from "@/hooks/useHotkeys";

interface ShortcutHelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string[]; desc: string }>;
}> = [
  {
    title: "全局",
    items: [
      { keys: ["?"], desc: "打开 / 关闭快捷键帮助" },
      { keys: ["Esc"], desc: "关闭当前抽屉、浮层或取消节点选中" },
    ],
  },
  {
    title: "画布",
    items: [
      { keys: ["⌘Z", "Ctrl+Z"], desc: "撤销画布操作（拖动、连线、布局）" },
      { keys: ["⌘⇧Z", "Ctrl+Y"], desc: "重做画布操作" },
      { keys: ["Backspace", "Delete"], desc: "删除选中节点或连线（分镜会弹确认）" },
      { keys: ["Space", "拖动"], desc: "平移画布" },
    ],
  },
  {
    title: "审片",
    items: [
      { keys: ["Space"], desc: "播放 / 暂停当前镜头视频" },
      { keys: ["←", "→"], desc: "切换上一镜 / 下一镜" },
      { keys: ["1"], desc: "标记当前镜头 OK" },
      { keys: ["2"], desc: "标记当前镜头待重跑" },
      { keys: ["3"], desc: "标记当前镜头未审" },
      { keys: ["R"], desc: "将当前镜头加入渲染队列" },
    ],
  },
];

export function ShortcutHelpDialog({
  open,
  onOpenChange,
}: ShortcutHelpDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="size-4 text-primary" />
            快捷键指南
          </DialogTitle>
          <DialogDescription>
            输入框聚焦或弹窗打开时会自动屏蔽非弹窗快捷键，避免误触。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-1">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <h4 className="text-xs font-semibold text-muted-foreground">
                {group.title}
              </h4>
              <div className="divide-y rounded-lg border bg-muted/20">
                {group.items.map((item) => (
                  <div
                    key={item.desc}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <span>{item.desc}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded border bg-background px-1.5 py-0.5 font-mono text-[11px] font-medium shadow-2xs"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Self-contained `?` hotkey listener + help dialog so toggling it never re-renders WorkspaceLayout. */
export function ShortcutHelpController() {
  const [open, setOpen] = useState(false);

  useHotkeys(
    [
      {
        key: "?",
        preventDefault: true,
        handler: () =>
          setOpen((prev) => {
            if (!prev && hasOpenModalDialog()) return prev;
            return !prev;
          }),
      },
    ],
    { scope: "dialog" }
  );

  return <ShortcutHelpDialog open={open} onOpenChange={setOpen} />;
}
