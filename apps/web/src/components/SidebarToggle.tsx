import { createContext, useContext, type ReactNode } from "react";
import { ChevronRight, Search } from "lucide-react";
import { setCommandPaletteOpen } from "@/hooks/useCommandPaletteStore";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

interface SidebarToggleValue {
  collapsed: boolean;
  expand: () => void;
}

const SidebarToggleContext = createContext<SidebarToggleValue | null>(null);

export function SidebarToggleProvider({
  value,
  children,
}: {
  value: SidebarToggleValue;
  children: ReactNode;
}) {
  return (
    <SidebarToggleContext.Provider value={value}>
      {children}
    </SidebarToggleContext.Provider>
  );
}

const HANDLE_CLASS =
  "grid size-6 shrink-0 place-items-center rounded-full border bg-card text-muted-foreground shadow-sm transition-colors hover:text-foreground";

/**
 * Expand handle (and quick command palette trigger) for the collapsed left
 * sidebar, rendered at the start of the main view's header so the collapsed
 * sidebar leaves no empty gutter.
 */
export function SidebarExpandButton({ className }: { className?: string }) {
  const ctx = useContext(SidebarToggleContext);
  if (!ctx?.collapsed) return null;
  return (
    <div className={cn("inline-flex shrink-0 items-center gap-1.5", className)}>
      <button
        type="button"
        title={withShortcutTitle("展开侧边栏", "mod+B")}
        aria-label="展开侧边栏"
        aria-expanded={false}
        onClick={ctx.expand}
        className={HANDLE_CLASS}
      >
        <ChevronRight className="size-3.5" />
      </button>
      <button
        type="button"
        title={withShortcutTitle("搜索或命令", "mod+K")}
        aria-label="打开快速命令面板"
        onClick={() => setCommandPaletteOpen(true)}
        className={HANDLE_CLASS}
      >
        <Search className="size-3" />
      </button>
    </div>
  );
}
