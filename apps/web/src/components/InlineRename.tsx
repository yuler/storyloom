import { useEffect, useRef, useState, type ReactNode } from "react";

interface InlineRenameProps {
  value: string;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onCommit: (name: string) => void;
  children: ReactNode;
}

/** 显示 children；editing 为 true 时换成输入框，Enter/失焦保存，Esc 取消。 */
export function InlineRename({
  value,
  editing,
  onEditingChange,
  onCommit,
  children,
}: InlineRenameProps) {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    if (!editing) return;
    doneRef.current = false;
    setDraft(value);
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing, value]);

  if (!editing) return <>{children}</>;

  const finish = (save: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const next = draft.trim();
    if (save && next && next !== value) onCommit(next);
    onEditingChange(false);
  };

  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      className="min-w-0 flex-1 rounded border border-primary/50 bg-background px-1 py-0.5 text-[13px] text-foreground outline-none"
    />
  );
}
