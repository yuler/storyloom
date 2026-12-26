import {
  computeSubtitleLayout,
  wrapSubtitleText,
  type SubtitleStyle,
} from "@storyloom/shared";

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

export function formatSrtTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function buildSrt(cues: SubtitleCue[]): string {
  const nonEmpty = cues
    .map((c) => ({ ...c, text: c.text.trim() }))
    .filter((c) => c.text.length > 0 && c.endSec > c.startSec);

  return nonEmpty
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${cue.text}\n`
    )
    .join("\n");
}

export function formatAssTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const totalCs = Math.round(clamped * 100);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\n/g, "\\N");
}

export function buildAss(
  cues: SubtitleCue[],
  options: {
    width: number;
    height: number;
    style?: Partial<SubtitleStyle> | null;
    fontName?: string;
  }
): string {
  const layout = computeSubtitleLayout(
    options.width,
    options.height,
    options.style
  );
  const p = layout.presetConfig;
  const fontName = options.fontName ?? "PingFang SC";

  const nonEmpty = cues
    .map((c) => ({ ...c, text: c.text.trim() }))
    .filter((c) => c.text.length > 0 && c.endSec > c.startSec);

  const lines = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${layout.width}`,
    `PlayResY: ${layout.height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${fontName},${layout.assFontSize},${p.assPrimaryColour},&H000000FF,${p.assOutlineColour},${p.assBackColour},${p.bold ? -1 : 0},0,0,0,100,100,0,0,${p.assBorderStyle},${layout.outline},${layout.shadow},2,${layout.marginH},${layout.marginH},${layout.marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...nonEmpty.map((cue) => {
      const wrapped = wrapSubtitleText(cue.text, layout.maxCharsPerLine);
      return `Dialogue: 0,${formatAssTime(cue.startSec)},${formatAssTime(cue.endSec)},Default,,0,0,0,,${escapeAssText(wrapped)}`;
    }),
    "",
  ];

  return lines.join("\n");
}
