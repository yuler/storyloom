export type ShortcutGroupId =
  | "global"
  | "navigation"
  | "canvas"
  | "storyboard"
  | "review";

export interface ShortcutEntry {
  id: string;
  /**
   * Key display tokens. Use canonical tokens:
   * - "mod" -> ⌘ (Mac) / Ctrl (Win)
   * - "ctrl" -> ⌃ (Mac) / Ctrl (Win)
   * - "alt" -> ⌥ (Mac) / Alt (Win)
   * - "shift" -> ⇧ (Mac) / Shift (Win)
   * - "backspace" -> ⌫ (Mac) / Backspace (Win)
   * Combinations are joined by "+" (e.g. "mod+B", "ctrl+shift+1~9").
   * Sequences/alternatives are multiple entries in `keys` with `separator`.
   */
  keys: string[];
  /** "then" for sequences like G -> C; "or" for alternatives like [ / ]; "plus" for Space + drag. */
  separator?: "then" | "or" | "plus";
  desc: string;
}

export interface ShortcutGroup {
  id: ShortcutGroupId;
  title: string;
  items: ShortcutEntry[];
}

export interface GChordItem {
  key: string;
  label: string;
  needsProject?: boolean;
}

export type ShortcutPlatform = "mac" | "windows" | "linux";

export type ShortcutKeyIcon =
  | "command"
  | "control"
  | "option"
  | "shift"
  | "windows"
  | "backspace"
  | "enter"
  | "space"
  | "arrow-left"
  | "arrow-right"
  | "arrow-up"
  | "arrow-down";

export interface ShortcutKeyPart {
  /** Optional vector icon to render for modifier / special keys. */
  icon?: ShortcutKeyIcon;
  /** Accessible / plain-text label for this key part. */
  label: string;
  /** Render both the icon and text label (e.g. Space keycap). */
  showLabelWithIcon?: boolean;
}

export function detectShortcutPlatform(
  platformOverride?: string
): ShortcutPlatform {
  const raw =
    platformOverride !== undefined
      ? platformOverride
      : typeof navigator === "undefined"
        ? "MacIntel"
        : ((navigator as Navigator & { userAgentData?: { platform?: string } })
            .userAgentData?.platform ??
          navigator.platform ??
          navigator.userAgent ??
          "");

  if (/mac|iphone|ipad|ipod/i.test(raw)) return "mac";
  if (/win/i.test(raw)) return "windows";
  if (/linux|x11|cros/i.test(raw)) return "linux";
  return "windows";
}

export function detectMacOS(): boolean {
  return detectShortcutPlatform() === "mac";
}

const MAC_TOKENS: Record<string, string> = {
  mod: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  meta: "⌘",
  super: "⌘",
  win: "⌘",
  shift: "⇧",
  backspace: "⌫",
  delete: "Del",
  enter: "⏎",
  return: "⏎",
  esc: "Esc",
  escape: "Esc",
  space: "Space",
};

const WIN_TOKENS: Record<string, string> = {
  mod: "Ctrl",
  ctrl: "Ctrl",
  alt: "Alt",
  meta: "Win",
  super: "Win",
  win: "Win",
  shift: "Shift",
  backspace: "Backspace",
  delete: "Del",
  enter: "Enter",
  return: "Enter",
  esc: "Esc",
  escape: "Esc",
  space: "Space",
};

const LINUX_TOKENS: Record<string, string> = {
  ...WIN_TOKENS,
  meta: "Super",
  super: "Super",
  win: "Super",
};

function resolvePlatform(
  platformOrIsMac: ShortcutPlatform | boolean
): ShortcutPlatform {
  if (typeof platformOrIsMac === "boolean") {
    return platformOrIsMac ? "mac" : "windows";
  }
  return platformOrIsMac;
}

/** Splits a canonical combo token like "mod+shift+Z" into structured visual parts. */
export function parseShortcutToken(
  token: string,
  platform: ShortcutPlatform = detectShortcutPlatform()
): ShortcutKeyPart[] {
  const rawParts = token === "+" ? ["+"] : token.split("+");
  return rawParts.map((raw) => {
    const part = raw.trim();
    const lower = part.toLowerCase();

    if (lower === "mod") {
      return platform === "mac"
        ? { icon: "command", label: "⌘" }
        : { label: "Ctrl" };
    }
    if (lower === "ctrl") {
      return platform === "mac"
        ? { icon: "control", label: "⌃" }
        : { label: "Ctrl" };
    }
    if (lower === "alt") {
      return platform === "mac"
        ? { icon: "option", label: "⌥" }
        : { label: "Alt" };
    }
    if (lower === "meta" || lower === "super" || lower === "win") {
      if (platform === "mac") return { icon: "command", label: "⌘" };
      if (platform === "windows") return { icon: "windows", label: "Win" };
      return { label: "Super" };
    }
    if (lower === "shift") {
      return {
        icon: "shift",
        label: platform === "mac" ? "⇧" : "Shift",
      };
    }
    if (lower === "backspace") {
      return {
        icon: "backspace",
        label: platform === "mac" ? "⌫" : "Backspace",
      };
    }
    if (lower === "delete" || lower === "del") {
      return { label: "Del" };
    }
    if (lower === "enter" || lower === "return") {
      return {
        icon: "enter",
        label: platform === "mac" ? "⏎" : "Enter",
      };
    }
    if (lower === "esc" || lower === "escape") {
      return { label: "Esc" };
    }
    if (lower === "space") {
      return { icon: "space", label: "Space", showLabelWithIcon: true };
    }
    if (part === "←" || lower === "arrowleft" || lower === "left") {
      return { icon: "arrow-left", label: "←" };
    }
    if (part === "→" || lower === "arrowright" || lower === "right") {
      return { icon: "arrow-right", label: "→" };
    }
    if (part === "↑" || lower === "arrowup" || lower === "up") {
      return { icon: "arrow-up", label: "↑" };
    }
    if (part === "↓" || lower === "arrowdown" || lower === "down") {
      return { icon: "arrow-down", label: "↓" };
    }
    return { label: part };
  });
}

/** Formats a single canonical combo string like "mod+shift+Z" into platform display text. */
export function formatShortcutToken(
  token: string,
  platformOrIsMac: ShortcutPlatform | boolean = detectShortcutPlatform()
): string {
  const platform = resolvePlatform(platformOrIsMac);
  const map =
    platform === "mac"
      ? MAC_TOKENS
      : platform === "linux"
        ? LINUX_TOKENS
        : WIN_TOKENS;
  const parts = token === "+" ? ["+"] : token.split("+");
  const mapped = parts.map((part) => {
    const lower = part.toLowerCase();
    return map[lower] ?? part;
  });
  if (platform === "mac") {
    // Join compactly when leading parts are single-char Mac symbols (⌘, ⌃, ⌥, ⇧).
    let out = "";
    for (let i = 0; i < mapped.length; i += 1) {
      const cur = mapped[i]!;
      const prev = i > 0 ? mapped[i - 1]! : "";
      const prevIsSymbol = prev.length === 1 && "⌘⌃⌥⇧".includes(prev);
      out += i === 0 ? cur : prevIsSymbol ? cur : `+${cur}`;
    }
    return out;
  }
  return mapped.join("+");
}

/** Formats a tooltip string with shortcut suffix, e.g. "自动整理 (⇧A)". */
export function withShortcutTitle(
  label: string,
  shortcut: string,
  platformOrIsMac: ShortcutPlatform | boolean = detectShortcutPlatform()
): string {
  return `${label} (${formatShortcutToken(shortcut, platformOrIsMac)})`;
}

export const G_CHORD_ITEMS: readonly GChordItem[] = [
  { key: "P", label: "切换项目" },
  { key: "H", label: "全部项目" },
  { key: "C", label: "全局角色库" },
  { key: "A", label: "项目素材", needsProject: true },
  { key: "S", label: "项目设置", needsProject: true },
  { key: "U", label: "用量统计" },
  { key: "D", label: "存储统计" },
];

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: "global",
    title: "全局与面板",
    items: [
      { id: "command-palette", keys: ["mod+K"], desc: "打开 / 关闭快速命令面板" },
      { id: "help", keys: ["?"], desc: "打开 / 关闭快捷键面板" },
      { id: "esc", keys: ["Esc"], desc: "关闭浮层、取消选中或输入框失焦" },
      { id: "sidebar", keys: ["mod+B"], desc: "折叠 / 展开左侧边栏" },
      { id: "queue", keys: ["mod+J"], desc: "展开 / 收起底部渲染队列" },
    ],
  },
  {
    id: "navigation",
    title: "项目与页面导航",
    items: [
      {
        id: "project-cycle",
        keys: ["[", "]"],
        separator: "or",
        desc: "切换上一 / 下一项目",
      },
      {
        id: "project-jump",
        keys: ["ctrl+shift+1~9"],
        desc: "直达第 1~9 个项目（按排序）",
      },
      {
        id: "episode-cycle",
        keys: ["alt+[", "alt+]"],
        separator: "or",
        desc: "切换上一 / 下一集",
      },
      {
        id: "view-tabs",
        keys: ["alt+1", "alt+2", "alt+3"],
        separator: "or",
        desc: "切换画布 / 分镜 / 审片",
      },
      {
        id: "go-switcher",
        keys: ["G", "P"],
        separator: "then",
        desc: "打开项目切换下拉框",
      },
      {
        id: "go-lobby",
        keys: ["G", "H"],
        separator: "then",
        desc: "跳转：全部项目大厅",
      },
      {
        id: "go-characters",
        keys: ["G", "C"],
        separator: "then",
        desc: "跳转：全局角色库",
      },
      {
        id: "go-assets",
        keys: ["G", "A"],
        separator: "then",
        desc: "跳转：项目素材",
      },
      {
        id: "go-settings",
        keys: ["G", "S"],
        separator: "then",
        desc: "跳转：项目设置",
      },
      {
        id: "go-usage",
        keys: ["G", "U"],
        separator: "then",
        desc: "跳转：用量统计",
      },
      {
        id: "go-storage",
        keys: ["G", "D"],
        separator: "then",
        desc: "跳转：存储统计",
      },
    ],
  },
  {
    id: "canvas",
    title: "画布视图",
    items: [
      { id: "undo", keys: ["mod+Z"], desc: "撤销画布操作" },
      { id: "redo", keys: ["mod+shift+Z"], desc: "重做画布操作" },
      {
        id: "delete",
        keys: ["backspace", "delete"],
        separator: "or",
        desc: "删除选中节点或连线",
      },
      {
        id: "pan",
        keys: ["滚轮 / 双指", "拖拽空白"],
        separator: "or",
        desc: "平移画布",
      },
      {
        id: "wheel-zoom",
        keys: ["mod+滚轮", "双指捏合"],
        separator: "or",
        desc: "缩放画布（亦支持 Ctrl+滚轮）",
      },
      {
        id: "zoom",
        keys: ["=", "-", "0"],
        separator: "or",
        desc: "放大 / 缩小 / 100%",
      },
      { id: "fit", keys: ["shift+1"], desc: "适配整张画布到视口" },
      { id: "arrange", keys: ["shift+A"], desc: "自动整理画布布局" },
      { id: "minimap", keys: ["M"], desc: "显示 / 隐藏小地图" },
      { id: "lock", keys: ["shift+L"], desc: "锁定 / 解锁画布" },
      { id: "inspector", keys: ["I"], desc: "打开本集属性检查器" },
      { id: "canvas-story", keys: ["S"], desc: "查看 / 编辑本集剧情概要" },
      { id: "batch-enqueue", keys: ["B"], desc: "批量加入渲染队列" },
      { id: "canvas-export", keys: ["E"], desc: "打开拼接成片弹窗" },
    ],
  },
  {
    id: "storyboard",
    title: "分镜规划",
    items: [
      { id: "sb-new", keys: ["N"], desc: "新增分镜" },
      { id: "sb-view", keys: ["V"], desc: "切换网格 / 列表布局" },
      { id: "sb-copy-refs", keys: ["C"], desc: "一键复制参考图" },
      { id: "sb-copy-prompts", keys: ["P"], desc: "一键复制分镜 Prompt" },
      { id: "sb-backfill", keys: ["U"], desc: "打开批量回填弹窗" },
      { id: "sb-story", keys: ["S"], desc: "查看 / 编辑本集剧情概要" },
      { id: "sb-batch-enqueue", keys: ["B"], desc: "批量加入渲染队列" },
      { id: "sb-export", keys: ["E"], desc: "打开拼接成片弹窗" },
    ],
  },
  {
    id: "review",
    title: "审片视图",
    items: [
      { id: "review-play", keys: ["Space"], desc: "播放 / 暂停当前镜头" },
      {
        id: "review-nav",
        keys: ["←", "→", "J", "K"],
        separator: "or",
        desc: "切换上一镜 / 下一镜",
      },
      {
        id: "review-status",
        keys: ["1", "2", "3", "0"],
        separator: "or",
        desc: "标记 OK / 待重跑 / 待定 / 未审",
      },
      { id: "review-enqueue", keys: ["R"], desc: "当前镜头加入渲染队列" },
      { id: "review-compare", keys: ["C"], desc: "切换版本对比模式" },
      { id: "review-story", keys: ["S"], desc: "查看 / 编辑本集剧情概要" },
      { id: "review-batch-enqueue", keys: ["B"], desc: "批量加入渲染队列" },
      { id: "review-export", keys: ["E"], desc: "打开拼接成片弹窗" },
    ],
  },
];
