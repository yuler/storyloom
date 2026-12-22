import type { QueueLogEntry } from "@storyloom/shared";
import { nowIso } from "../lib/ids";
import { heartbeatKey } from "./logFormat";

const MAX_LOG_LINES = 120;

/** Rolling log shown in the UI; consecutive heartbeat lines replace each other. */
export class QueueLogBuffer {
  entries: QueueLogEntry[] = [];
  private lastKey: string | null = null;

  /** Returns true when something was recorded. */
  add(msg: string): boolean {
    const lines = msg
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) return false;
    const ts = nowIso();
    for (const line of lines) {
      const key = heartbeatKey(line);
      if (key !== null && key === this.lastKey && this.entries.length > 0) {
        this.entries[this.entries.length - 1] = { ts, line };
      } else {
        this.entries.push({ ts, line });
      }
      this.lastKey = key;
    }
    if (this.entries.length > MAX_LOG_LINES) {
      this.entries = this.entries.slice(-MAX_LOG_LINES);
    }
    return true;
  }
}
