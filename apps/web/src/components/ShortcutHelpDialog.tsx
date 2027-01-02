import { Fragment } from "react";
import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, ShortcutToken } from "@/components/ui/kbd";
import { hasOpenModalDialog, isEditableTarget, useHotkeys } from "@/hooks/useHotkeys";
import {
  usePendingChord,
  useShortcutHelpOpen,
  useShowKbdHints,
} from "@/hooks/useShortcutStore";
import {
  formatShortcutToken,
  G_CHORD_ITEMS,
  SHORTCUT_GROUPS,
  type ShortcutEntry,
  type ShortcutGroup,
  type ShortcutGroupId,
} from "@/lib/shortcuts";

interface ShortcutHelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function resolveActiveGroup(pathname: string): ShortcutGroupId {
  if (/\/episodes\/[^/]+\/canvas/.test(pathname)) return "canvas";
  if (/\/episodes\/[^/]+\/storyboard/.test(pathname)) return "storyboard";
  if (/\/episodes\/[^/]+\/review/.test(pathname)) return "review";
  return "navigation";
}

function ShortcutKeys({ item }: { item: ShortcutEntry }) {
  const sep =
    item.separator === "then"
      ? "then"
      : item.separator === "plus"
        ? "+"
        : item.separator === "or"
          ? "/"
          : null;

  return (
    <span className="flex shrink-0 items-center gap-1">
      {item.keys.map((token, idx) => (
        <Fragment key={`${item.id}-${token}-${idx}`}>
          {idx > 0 && sep && (
            <span className="text-[10px] text-muted-foreground/70">
              {sep === "then" ? "→" : sep}
            </span>
          )}
          <ShortcutToken
            token={token}
            className="h-5 min-w-5 bg-background px-1.5 text-[11px] text-foreground"
          />
        </Fragment>
      ))}
    </span>
  );
}

function ShortcutGroupCard({
  group,
  isCurrent,
  twoColumnItems = false,
}: {
  group: ShortcutGroup;
  isCurrent: boolean;
  twoColumnItems?: boolean;
}) {
  return (
    <div
      className={`flex flex-col overflow-hidden rounded-lg border ${
        isCurrent
          ? "border-primary/40 bg-primary/[0.02] ring-1 ring-primary/15"
          : "bg-muted/15"
      }`}
    >
      <div className="flex items-center justify-between border-b bg-muted/30 px-3 py-1.5">
        <h4 className="text-xs font-semibold text-foreground">{group.title}</h4>
        {isCurrent && (
          <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
            当前页面
          </span>
        )}
      </div>
      <div
        className={
          twoColumnItems
            ? "grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-y-0"
            : "divide-y"
        }
      >
        {group.items.map((item, idx) => (
          <div
            key={item.id}
            className={`flex items-center justify-between gap-3 px-3 py-1.5 text-xs ${
              twoColumnItems
                ? `${idx % 2 === 1 ? "sm:border-l" : ""} ${idx >= 2 ? "sm:border-t" : ""}`
                : ""
            }`}
          >
            <span className="text-foreground/90">{item.desc}</span>
            <ShortcutKeys item={item} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ShortcutHelpDialog({
  open,
  onOpenChange,
}: ShortcutHelpDialogProps) {
  const [showKbd, setShowKbd] = useShowKbdHints();
  const pathname =
    open && typeof window !== "undefined" ? window.location.pathname : "";
  const activeGroup = resolveActiveGroup(pathname);

  const byId = new Map(SHORTCUT_GROUPS.map((g) => [g.id, g]));
  const globalGroup = byId.get("global");
  const navGroup = byId.get("navigation");
  const canvasGroup = byId.get("canvas");
  const storyboardGroup = byId.get("storyboard");
  const reviewGroup = byId.get("review");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-shortcut-help-dialog="true"
        className="max-h-[88vh] overflow-y-auto sm:max-w-3xl lg:max-w-5xl"
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2">
                <Keyboard className="size-4 text-primary" />
                快捷键指南
              </DialogTitle>
              <DialogDescription className="mt-1">
                输入框内默认屏蔽普通快捷键（仅放行 Esc 失焦及{" "}
                {formatShortcutToken("mod+K")} / {formatShortcutToken("mod+B")}{" "}
                / {formatShortcutToken("mod+J")}{" "}
                全局键），弹窗打开时自动暂停背景快捷键。
              </DialogDescription>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5 text-xs select-none hover:bg-muted/70">
              <input
                type="checkbox"
                checked={showKbd}
                onChange={(e) => setShowKbd(e.target.checked)}
                className="size-3.5 accent-primary"
              />
              <span className="font-medium text-foreground">
                按钮显示 KBD 提示
              </span>
            </label>
          </div>
        </DialogHeader>

        <div className="space-y-3 pt-1">
          {globalGroup && (
            <ShortcutGroupCard
              group={globalGroup}
              isCurrent={globalGroup.id === activeGroup}
              twoColumnItems
            />
          )}

          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 lg:grid-cols-3">
            {navGroup && (
              <ShortcutGroupCard
                group={navGroup}
                isCurrent={navGroup.id === activeGroup}
              />
            )}
            {canvasGroup && (
              <ShortcutGroupCard
                group={canvasGroup}
                isCurrent={canvasGroup.id === activeGroup}
              />
            )}
            <div className="flex flex-col gap-3 md:col-span-2 lg:col-span-1">
              {storyboardGroup && (
                <ShortcutGroupCard
                  group={storyboardGroup}
                  isCurrent={storyboardGroup.id === activeGroup}
                />
              )}
              {reviewGroup && (
                <ShortcutGroupCard
                  group={reviewGroup}
                  isCurrent={reviewGroup.id === activeGroup}
                />
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Subtle bottom-right HUD shown briefly after pressing `G` to guide chord navigation. */
export function GChordHud() {
  const pending = usePendingChord();
  if (pending !== "g") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-12 right-4 z-50 flex flex-wrap items-center gap-2 rounded-lg border bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-lg backdrop-blur-xs"
    >
      <span className="flex items-center gap-1 font-semibold text-primary">
        <Kbd className="h-5 min-w-5 bg-primary/10 text-primary">G</Kbd>
        <span>前往</span>
      </span>
      <span className="h-3.5 w-px bg-border" />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {G_CHORD_ITEMS.map((item) => (
          <span key={item.key} className="inline-flex items-center gap-1">
            <Kbd>{item.key}</Kbd>
            <span className="text-[11px] text-muted-foreground">
              {item.label}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Self-contained `?` hotkey listener + help dialog + G-chord HUD + Esc-blur guard. */
export function ShortcutHelpController() {
  const [open, setOpen] = useShortcutHelpOpen();

  useHotkeys(
    [
      {
        key: "?",
        preventDefault: true,
        handler: () => {
          if (!open && hasOpenModalDialog()) return;
          setOpen(!open);
        },
      },
      {
        key: "Escape",
        allowInInput: true,
        handler: (event) => {
          if (hasOpenModalDialog()) return;
          if (isEditableTarget(event.target) && event.target instanceof HTMLElement) {
            event.target.blur();
          }
        },
      },
    ],
    { scope: "dialog" }
  );

  return (
    <>
      <ShortcutHelpDialog open={open} onOpenChange={setOpen} />
      <GChordHud />
    </>
  );
}
