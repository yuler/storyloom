import { describe, expect, it } from "bun:test";
import {
  formatShortcutToken,
  G_CHORD_ITEMS,
  SHORTCUT_GROUPS,
  withShortcutTitle,
} from "./shortcuts";

describe("shortcuts formatting & registry", () => {
  it("formats canonical combos for macOS and Windows", () => {
    expect(formatShortcutToken("mod+B", true)).toBe("⌘B");
    expect(formatShortcutToken("mod+B", false)).toBe("Ctrl+B");

    expect(formatShortcutToken("mod+shift+Z", true)).toBe("⌘⇧Z");
    expect(formatShortcutToken("mod+shift+Z", false)).toBe("Ctrl+Shift+Z");

    expect(formatShortcutToken("ctrl+shift+1~9", true)).toBe("⌃⇧1~9");
    expect(formatShortcutToken("ctrl+shift+1~9", false)).toBe(
      "Ctrl+Shift+1~9"
    );

    expect(formatShortcutToken("alt+1", true)).toBe("⌥1");
    expect(formatShortcutToken("alt+1", false)).toBe("Alt+1");

    expect(withShortcutTitle("自动整理", "shift+A", true)).toBe(
      "自动整理 (⇧A)"
    );
    expect(withShortcutTitle("自动整理", "shift+A", false)).toBe(
      "自动整理 (Shift+A)"
    );
  });

  it("registers all groups with unique ids and includes storage analytics G D", () => {
    const ids = SHORTCUT_GROUPS.flatMap((g) => g.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("go-storage");
    expect(G_CHORD_ITEMS.some((i) => i.key === "D" && i.label === "存储统计")).toBe(
      true
    );
  });
});
