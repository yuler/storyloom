import { Fragment } from "react";
import {
  ArrowBigUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronUp,
  Command,
  CornerDownLeft,
  Delete,
  Option,
  Space,
} from "lucide-react";
import { useShowKbdHints } from "@/hooks/useShortcutStore";
import {
  detectShortcutPlatform,
  parseShortcutToken,
  type ShortcutKeyIcon,
  type ShortcutPlatform,
} from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

interface KbdProps {
  children: React.ReactNode;
  className?: string;
}

export function Kbd({ children, className }: KbdProps) {
  return (
    <kbd
      className={cn(
        "inline-flex h-4 min-w-4 shrink-0 items-center justify-center gap-0.5 rounded-[4px] border border-border/80 bg-muted/70 px-1 font-sans text-[10px] font-medium leading-none tracking-tight text-muted-foreground shadow-2xs",
        className
      )}
    >
      {children}
    </kbd>
  );
}

function WindowsKeyIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M1.5 2.75 7.25 2v5.5H1.5V2.75Zm6.75-.88L14.5 1v6.5H8.25V1.87ZM1.5 8.5h5.75V14l-5.75-.75V8.5Zm6.75 0H14.5V15l-6.25-.87V8.5Z" />
    </svg>
  );
}

function ShortcutKeyGlyph({ icon }: { icon: ShortcutKeyIcon }) {
  // Explicit `size-*` class prevents Button's `[&_svg:not([class*='size-'])]:size-4` override.
  const iconClass = "size-[1.15em] shrink-0";
  switch (icon) {
    case "command":
      return <Command className={iconClass} strokeWidth={2} />;
    case "control":
      return <ChevronUp className={iconClass} strokeWidth={2.2} />;
    case "option":
      return <Option className={iconClass} strokeWidth={2} />;
    case "shift":
      return <ArrowBigUp className="size-[1.2em] shrink-0" strokeWidth={1.9} />;
    case "windows":
      return <WindowsKeyIcon className="size-[1.05em] shrink-0" />;
    case "backspace":
      return <Delete className={iconClass} strokeWidth={1.9} />;
    case "enter":
      return <CornerDownLeft className={iconClass} strokeWidth={2} />;
    case "space":
      return <Space className={iconClass} strokeWidth={2} />;
    case "arrow-left":
      return <ArrowLeft className={iconClass} strokeWidth={2} />;
    case "arrow-right":
      return <ArrowRight className={iconClass} strokeWidth={2} />;
    case "arrow-up":
      return <ArrowUp className={iconClass} strokeWidth={2} />;
    case "arrow-down":
      return <ArrowDown className={iconClass} strokeWidth={2} />;
  }
}

interface ShortcutTokenProps {
  token: string;
  platform?: ShortcutPlatform;
  className?: string;
}

/** Renders a single shortcut token (e.g. "shift+A", "mod+shift+Z") inside a styled <Kbd> with crisp vector key icons. */
export function ShortcutToken({
  token,
  platform = detectShortcutPlatform(),
  className,
}: ShortcutTokenProps) {
  const parts = parseShortcutToken(token, platform);
  const showPlus = platform !== "mac";

  return (
    <Kbd className={className}>
      {parts.map((part, idx) => (
        <Fragment key={`${part.label}-${idx}`}>
          {idx > 0 && showPlus && (
            <span className="text-[0.85em] leading-none opacity-55">+</span>
          )}
          {part.icon ? (
            part.showLabelWithIcon ? (
              <span className="inline-flex items-center gap-0.5">
                <ShortcutKeyGlyph icon={part.icon} />
                <span>{part.label}</span>
              </span>
            ) : (
              <ShortcutKeyGlyph icon={part.icon} />
            )
          ) : (
            <span>{part.label}</span>
          )}
        </Fragment>
      ))}
    </Kbd>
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
        <ShortcutToken
          key={`${token}-${idx}`}
          token={token}
          className={kbdClassName}
        />
      ))}
    </span>
  );
}
