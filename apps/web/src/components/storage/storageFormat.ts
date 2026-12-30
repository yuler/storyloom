export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  if (idx === 0) return `${Math.round(value)} B`;
  if (value >= 100) return `${value.toFixed(0)} ${units[idx]}`;
  if (value >= 10) return `${value.toFixed(1)} ${units[idx]}`;
  return `${value.toFixed(2)} ${units[idx]}`;
}

export function formatPercent(part: number, total: number): string {
  if (total <= 0 || part <= 0) return "0%";
  const pct = (part / total) * 100;
  if (pct < 0.1) return "<0.1%";
  if (pct < 10) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const SEGMENT_COLORS = {
  current: {
    bar: "bg-emerald-500",
    dot: "bg-emerald-500",
    stroke: "#10b981",
    label: "当前视频",
  },
  historical: {
    bar: "bg-amber-500",
    dot: "bg-amber-500",
    stroke: "#f59e0b",
    label: "历史版本",
  },
  discarded: {
    bar: "bg-rose-500",
    dot: "bg-rose-500",
    stroke: "#f43f5e",
    label: "已废弃",
  },
  imageAndExport: {
    bar: "bg-sky-500",
    dot: "bg-sky-500",
    stroke: "#0ea5e9",
    label: "图片与成片",
  },
} as const;
