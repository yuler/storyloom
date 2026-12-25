import { createContext, useContext, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface SidebarToggleValue {
  collapsed: boolean;
  expand: () => void;
  /** Right-hand inspector pane; omitted when the current view has none. */
  inspectorCollapsed?: boolean;
  expandInspector?: () => void;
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
 * Expand handle for the collapsed left sidebar, rendered at the start of the
 * main view's header so the collapsed sidebar leaves no empty gutter.
 */
export function SidebarExpandButton({ className }: { className?: string }) {
  const ctx = useContext(SidebarToggleContext);
  if (!ctx?.collapsed) return null;
  return (
    <button
      type="button"
      title="展开侧边栏"
      aria-label="展开侧边栏"
      aria-expanded={false}
      onClick={ctx.expand}
      className={cn(HANDLE_CLASS, className)}
    >
      <ChevronRight className="size-3.5" />
    </button>
  );
}

/** Expand handle for the collapsed inspector, rendered at the end of the header. */
export function InspectorExpandButton({ className }: { className?: string }) {
  const ctx = useContext(SidebarToggleContext);
  if (!ctx?.inspectorCollapsed || !ctx.expandInspector) return null;
  return (
    <button
      type="button"
      title="展开属性面板"
      aria-label="展开属性面板"
      aria-expanded={false}
      onClick={ctx.expandInspector}
      className={cn(HANDLE_CLASS, className)}
    >
      <ChevronLeft className="size-3.5" />
    </button>
  );
}
