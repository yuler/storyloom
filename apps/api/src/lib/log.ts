export function formatLogTimestamp(date: Date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

export function formatLogPrefix(scope: string, date?: Date): string {
  return `[${formatLogTimestamp(date)}] [${scope}]`;
}

export function formatLogLines(
  scope: string,
  message: string,
  date?: Date
): string {
  const prefix = formatLogPrefix(scope, date);
  return message
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .map((line) => `${prefix} ${line}`)
    .join("\n");
}
