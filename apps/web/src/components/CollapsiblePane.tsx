import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import { cn } from "@/lib/utils";

interface CollapsiblePaneProps {
  side: "left" | "right";
  storageKey: string;
  label: string;
  /** Controlled state; when set, `storageKey` is ignored. */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Hide the handle when collapsed (an expand button lives elsewhere). */
  externalExpandHandle?: boolean;
  children: ReactNode;
}

/**
 * Side pane that slides shut (width animates to 0) with a handle on its inner edge.
 * The handle stays visible when collapsed so the pane can be reopened.
 */
export function CollapsiblePane({
  side,
  storageKey,
  label,
  collapsed: controlledCollapsed,
  onCollapsedChange,
  externalExpandHandle = false,
  children,
}: CollapsiblePaneProps) {
  const [localCollapsed, setLocalCollapsed] = usePersistedBool(storageKey, false);
  const collapsed = controlledCollapsed ?? localCollapsed;
  const setCollapsed = (next: boolean) =>
    onCollapsedChange ? onCollapsedChange(next) : setLocalCollapsed(next);
  const hideHandle = collapsed && externalExpandHandle;
  const left = side === "left";
  // Chevron points where the pane will move when clicked.
  const pointsLeft = left ? !collapsed : collapsed;
  const Icon = pointsLeft ? ChevronLeft : ChevronRight;

  return (
    <div
      className={cn(
        "relative z-20 flex shrink-0 transition-[padding] duration-200",
        // Reserve a gutter for the handle when collapsed so it doesn't cover content.
        collapsed && !hideHandle && (left ? "pr-8" : "pl-8")
      )}
    >
      <div
        className={cn(
          "grid transition-[grid-template-columns] duration-200 ease-out",
          collapsed ? "grid-cols-[0fr]" : "grid-cols-[1fr]"
        )}
      >
        <div className="flex min-w-0 overflow-hidden" inert={collapsed}>
          {children}
        </div>
      </div>
      {!hideHandle && (
        <button
          type="button"
          title={collapsed ? `展开${label}` : `收起${label}`}
          aria-label={collapsed ? `展开${label}` : `收起${label}`}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          className={cn(
            "absolute top-4 grid size-6 place-items-center rounded-full border bg-card text-muted-foreground shadow-sm transition-[margin,color] duration-200 hover:text-foreground",
            left
              ? collapsed
                ? "right-1"
                : "left-full -ml-3"
              : collapsed
                ? "left-1"
                : "right-full -mr-3"
          )}
        >
          <Icon className="size-3.5" />
        </button>
      )}
    </div>
  );
}
