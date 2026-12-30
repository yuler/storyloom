import { Fragment } from "react";
import { useShowKbdHints } from "@/hooks/useShortcutStore";
import { formatShortcutToken } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

interface KbdProps {
  children: React.ReactNode;
  className?: string;
}

export function Kbd({ children, className }: KbdProps) {
  return (
    <kbd
      className={cn(
        "inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded border border-border/80 bg-muted/70 px-1 font-mono text-[10px] font-medium leading-none text-muted-foreground shadow-2xs",
        className
      )}
    >
      {children}
    </kbd>
  );
}

interface ShortcutKbdProps {
  /** Single key token (e.g. "mod+B", "N") or sequence tokens (e.g. ["G", "C"]). */
  keys: string | readonly string[];
  /** Always render regardless of the global KBD visibility toggle (e.g. inside the help dialog). */
  alwaysShow?: boolean;
  className?: string;
  kbdClassName?: string;
}

export function ShortcutKbd({
  keys,
  alwaysShow = false,
  className,
  kbdClassName,
}: ShortcutKbdProps) {
  const [showKbd] = useShowKbdHints();
  if (!alwaysShow && !showKbd) return null;

  const list = typeof keys === "string" ? [keys] : keys;
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex shrink-0 items-center gap-0.5", className)}
    >
      {list.map((token, idx) => (
        <Fragment key={`${token}-${idx}`}>
          <Kbd className={kbdClassName}>{formatShortcutToken(token)}</Kbd>
        </Fragment>
      ))}
    </span>
  );
}
