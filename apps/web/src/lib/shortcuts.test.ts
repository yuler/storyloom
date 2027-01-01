import { describe, expect, it } from "bun:test";
import {
  detectShortcutPlatform,
  formatShortcutToken,
  G_CHORD_ITEMS,
  parseShortcutToken,
  SHORTCUT_GROUPS,
  withShortcutTitle,
} from "./shortcuts";

describe("shortcuts formatting & registry", () => {
  it("detects macOS, Windows, and Linux platforms", () => {
    expect(detectShortcutPlatform("MacIntel")).toBe("mac");
    expect(detectShortcutPlatform("Win32")).toBe("windows");
    expect(detectShortcutPlatform("Linux x86_64")).toBe("linux");
  });

  it("formats canonical combos for macOS, Windows, and Linux", () => {
    expect(formatShortcutToken("mod+B", true)).toBe("⌘B");
    expect(formatShortcutToken("mod+B", false)).toBe("Ctrl+B");
    expect(formatShortcutToken("mod+B", "linux")).toBe("Ctrl+B");

    expect(formatShortcutToken("mod+shift+Z", true)).toBe("⌘⇧Z");
    expect(formatShortcutToken("mod+shift+Z", false)).toBe("Ctrl+Shift+Z");
    expect(formatShortcutToken("mod+shift+Z", "linux")).toBe("Ctrl+Shift+Z");

    expect(formatShortcutToken("ctrl+shift+1~9", true)).toBe("⌃⇧1~9");
    expect(formatShortcutToken("ctrl+shift+1~9", false)).toBe(
      "Ctrl+Shift+1~9"
    );

    expect(formatShortcutToken("alt+1", true)).toBe("⌥1");
    expect(formatShortcutToken("alt+1", false)).toBe("Alt+1");

    expect(formatShortcutToken("meta+K", "mac")).toBe("⌘K");
    expect(formatShortcutToken("meta+K", "windows")).toBe("Win+K");
    expect(formatShortcutToken("meta+K", "linux")).toBe("Super+K");

    expect(withShortcutTitle("自动整理", "shift+A", true)).toBe(
      "自动整理 (⇧A)"
    );
    expect(withShortcutTitle("自动整理", "shift+A", false)).toBe(
      "自动整理 (Shift+A)"
    );
  });

  it("parses shortcut tokens into platform-aware icon/text parts", () => {
    expect(parseShortcutToken("shift+A", "mac")).toEqual([
      { icon: "shift", label: "⇧" },
      { label: "A" },
    ]);
    expect(parseShortcutToken("shift+A", "windows")).toEqual([
      { icon: "shift", label: "Shift" },
      { label: "A" },
    ]);
    expect(parseShortcutToken("shift+A", "linux")).toEqual([
      { icon: "shift", label: "Shift" },
      { label: "A" },
    ]);

    expect(parseShortcutToken("mod+shift+Z", "mac")).toEqual([
      { icon: "command", label: "⌘" },
      { icon: "shift", label: "⇧" },
      { label: "Z" },
    ]);
    expect(parseShortcutToken("mod+shift+Z", "windows")).toEqual([
      { label: "Ctrl" },
      { icon: "shift", label: "Shift" },
      { label: "Z" },
    ]);
    expect(parseShortcutToken("meta+K", "windows")).toEqual([
      { icon: "windows", label: "Win" },
      { label: "K" },
    ]);
    expect(parseShortcutToken("meta+K", "linux")).toEqual([
      { label: "Super" },
      { label: "K" },
    ]);
    expect(parseShortcutToken("←", "linux")).toEqual([
      { icon: "arrow-left", label: "←" },
    ]);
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
