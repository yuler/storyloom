/** Replace generation ids in remote log lines with the local shot names. */
export function decorateShotNames(
  line: string,
  nameById: ReadonlyMap<string, string>
): string {
  if (nameById.size === 0) return line;
  return line.replace(/gen_[0-9a-f]+/g, (id) => nameById.get(id) || id);
}

/**
 * Periodic progress lines (heartbeats) share a key so the log keeps only the
 * latest one per stage instead of flooding the buffer; null for normal lines.
 */
export function heartbeatKey(line: string): string | null {
  const beat = /^\[(\w+)\] .*\.\.\. 已用 \d+s/.exec(line);
  if (beat) return beat[1];
  // Legacy wording emitted by older remote_worker.py versions.
  if (/^\[render\] Still rendering /.test(line)) return "render";
  return null;
}
