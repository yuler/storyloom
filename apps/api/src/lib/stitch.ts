import fs from "node:fs";
import path from "node:path";
import {
  hasSubtitleTimestamps,
  parseShotSubtitles,
  resolveSubtitleStyle,
  VERTICAL_SHORT_DRAMA_SUBTITLE_STYLE,
  type CanvasData,
  type EpisodeExport,
  type EpisodeStoryboard,
  type StitchEpisodeRequest,
  type StitchTransition,
  type SubtitleStyle,
  type VideoDefaults,
} from "@storyloom/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getRunsDir } from "../config";
import type { AppDb } from "../db";
import { assets, episodes, generations, projects, shots } from "../db/schema";
import { getAssetStore } from "./assetStore";
import { newId, nowIso, parseJson } from "./ids";
import { getMergedEpisodeCanvas, listEpisodeScenes } from "./sceneCanvas";
import {
  buildAss,
  buildSrt,
  formatAssTime,
  formatSrtTime,
  type SubtitleCue,
} from "./stitchSubtitles";

export { buildAss, buildSrt, formatAssTime, formatSrtTime, type SubtitleCue };

export interface ResolvedClip {
  shotId: string;
  shotName: string;
  subtitle: string;
  continueFromPrev?: boolean;
  generationId: string;
  assetId: string;
  filePath: string;
}

export interface SkippedShot {
  shotId: string;
  shotName: string;
  reason: string;
}

export interface ProbedClip extends ResolvedClip {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

export function orderEpisodeShots<T extends { id: string }>(
  shotRows: T[],
  storyboard: EpisodeStoryboard | null,
  explicitShotIds?: string[]
): T[] {
  const byId = new Map(shotRows.map((s) => [s.id, s]));

  if (explicitShotIds && explicitShotIds.length > 0) {
    const ordered: T[] = [];
    const seen = new Set<string>();
    for (const id of explicitShotIds) {
      const row = byId.get(id);
      if (row && !seen.has(id)) {
        ordered.push(row);
        seen.add(id);
      }
    }
    return ordered;
  }

  if (storyboard && storyboard.shots.length > 0) {
    const ordered: T[] = [];
    const seen = new Set<string>();
    const sbSorted = [...storyboard.shots].sort((a, b) => a.order - b.order);
    for (const sbShot of sbSorted) {
      if (sbShot.syncedShotId) {
        const row = byId.get(sbShot.syncedShotId);
        if (row && !seen.has(row.id)) {
          ordered.push(row);
          seen.add(row.id);
        }
      }
    }
    for (const row of shotRows) {
      if (!seen.has(row.id)) {
        ordered.push(row);
        seen.add(row.id);
      }
    }
    return ordered;
  }

  return shotRows;
}

export function findActiveVersionByShotId(
  canvas: CanvasData
): Map<string, string> {
  const shotNodeToShotId = new Map<string, string>();
  const videoNodeActiveVersion = new Map<string, string>();

  for (const node of canvas.nodes) {
    if (node.type === "shot" && typeof node.data?.shotId === "string") {
      shotNodeToShotId.set(node.id, node.data.shotId);
    } else if (
      node.type === "video" &&
      typeof node.data?.activeVersionId === "string" &&
      node.data.activeVersionId.trim()
    ) {
      videoNodeActiveVersion.set(node.id, node.data.activeVersionId);
    }
  }

  const result = new Map<string, string>();
  for (const edge of canvas.edges) {
    const shotId = shotNodeToShotId.get(edge.source);
    const activeVersionId = videoNodeActiveVersion.get(edge.target);
    if (shotId && activeVersionId) {
      result.set(shotId, activeVersionId);
    }
  }
  return result;
}

const ONE_FRAME_SEC = 1 / 24;

export function computeTimelineCues(
  clips: Array<{ durationSec: number; subtitle: string; continueFromPrev?: boolean }>,
  transition: StitchTransition,
  transitionSec: number
): { cues: SubtitleCue[]; totalDurationSec: number; effectiveTransSec: number } {
  if (clips.length === 0) {
    return { cues: [], totalDurationSec: 0, effectiveTransSec: 0 };
  }

  const useXfade =
    transition !== "none" && transitionSec > 0 && clips.length > 1;
  const minDur = Math.min(...clips.map((c) => c.durationSec));
  const effTrans = useXfade
    ? Math.min(transitionSec, Math.max(0.05, minDur / 2 - 0.05))
    : 0;

  const starts: number[] = [];
  const ends: number[] = [];
  let elapsed = 0;

  for (let i = 0; i < clips.length; i++) {
    const isChained = i > 0 && Boolean(clips[i].continueFromPrev);
    const dur = isChained
      ? Math.max(0.1, clips[i].durationSec - ONE_FRAME_SEC)
      : clips[i].durationSec;
    if (i === 0) {
      starts.push(0);
      ends.push(dur);
      elapsed = dur;
    } else if (useXfade && !isChained) {
      const offset = Math.max(0, elapsed - effTrans);
      starts.push(offset);
      ends.push(offset + dur);
      elapsed = offset + dur;
    } else {
      starts.push(elapsed);
      ends.push(elapsed + dur);
      elapsed += dur;
    }
  }

  const cues: SubtitleCue[] = [];
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const isChained = i > 0 && Boolean(clip.continueFromPrev);
    const winStart = i === 0 ? 0.05 : starts[i] + (useXfade && !isChained ? 0.05 : 0.02);
    const nextStart = i + 1 < clips.length ? starts[i + 1] : ends[i];
    const winEnd = Math.max(
      winStart + 0.1,
      Math.min(ends[i], nextStart) - 0.05
    );

    const raw = clip.subtitle.trim();
    if (!raw) continue;

    if (!hasSubtitleTimestamps(raw) && !raw.includes("\n")) {
      cues.push({ startSec: winStart, endSec: winEnd, text: raw });
      continue;
    }

    const relativeCues = parseShotSubtitles(raw, clip.durationSec);
    for (const rel of relativeCues) {
      const absStart = Math.max(winStart, starts[i] + rel.startSec);
      const absEnd = Math.min(winEnd, starts[i] + rel.endSec);
      if (absEnd > absStart + 0.05) {
        cues.push({ startSec: absStart, endSec: absEnd, text: rel.text });
      }
    }
  }

  return {
    cues,
    totalDurationSec: elapsed,
    effectiveTransSec: effTrans,
  };
}

const FFPROBE_TIMEOUT_MS = 30_000;
const FFMPEG_TIMEOUT_MS = 20 * 60_000;
const STITCH_CHUNK_SIZE = 20;

export async function probeClip(filePath: string): Promise<{
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}> {
  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "error",
      "-show_entries",
      "format=duration:stream=codec_type,width,height",
      "-of",
      "json",
      filePath,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      proc.kill("SIGKILL");
    } catch {
      // Ignore already exited.
    }
  }, FFPROBE_TIMEOUT_MS);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (timedOut) {
      throw new Error(`ffprobe timed out after ${FFPROBE_TIMEOUT_MS}ms for ${filePath}`);
    }
    if (exitCode !== 0) {
      throw new Error(`ffprobe failed for ${filePath}: ${stderr.trim()}`);
    }
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
      }>;
    };
    const durationSec = Number(parsed.format?.duration ?? 0);
    const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
    const hasAudio = Boolean(
      parsed.streams?.some((s) => s.codec_type === "audio")
    );
    return {
      durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1,
      width: videoStream?.width ?? 960,
      height: videoStream?.height ?? 544,
      hasAudio,
    };
  } finally {
    clearTimeout(timer);
  }
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

async function runFfmpegStitchSinglePass(options: {
  clips: ProbedClip[];
  outVideoPath: string;
  srtPath?: string | null;
  assPath?: string | null;
  muteAudio: boolean;
  normalizeAudio?: boolean;
  bgmPath?: string | null;
  bgmVolume?: number;
  bgmDucking?: boolean;
  totalDurationSec?: number;
  burnSubtitles: boolean;
  transition: StitchTransition;
  effectiveTransSec: number;
}): Promise<void> {
  const {
    clips,
    outVideoPath,
    srtPath,
    assPath,
    muteAudio,
    normalizeAudio = true,
    bgmPath = null,
    bgmVolume = 0.22,
    bgmDucking = true,
    totalDurationSec,
    burnSubtitles,
    transition,
    effectiveTransSec,
  } = options;

  const targetW = clips[0].width;
  const targetH = clips[0].height;
  const useXfade =
    transition !== "none" && effectiveTransSec > 0 && clips.length > 1;
  const hasBgm = !muteAudio && Boolean(bgmPath);

  const cmd: string[] = ["ffmpeg", "-y"];
  for (const clip of clips) {
    cmd.push("-i", clip.filePath);
  }
  if (hasBgm && bgmPath) {
    cmd.push("-stream_loop", "-1", "-i", bgmPath);
  }

  const filters: string[] = [];
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const trimChained = i > 0 && Boolean(clip.continueFromPrev);
    const vTrim = trimChained ? ",trim=start_frame=1,setpts=PTS-STARTPTS" : "";
    filters.push(
      `[${i}:v]setpts=PTS-STARTPTS,fps=24,scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p${vTrim}[v${i}]`
    );
    if (!muteAudio) {
      if (clip.hasAudio) {
        const aTrim = trimChained
          ? `,atrim=start=${ONE_FRAME_SEC.toFixed(6)},asetpts=PTS-STARTPTS`
          : "";
        const norm = normalizeAudio ? ",loudnorm=I=-16:TP=-1.5:LRA=11" : "";
        filters.push(
          `[${i}:a]asetpts=PTS-STARTPTS,aresample=32000,aformat=channel_layouts=stereo${aTrim}${norm}[a${i}]`
        );
      } else {
        const dur = trimChained
          ? Math.max(0.1, clip.durationSec - ONE_FRAME_SEC)
          : clip.durationSec;
        filters.push(
          `anullsrc=r=32000:cl=stereo,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`
        );
      }
    }
  }

  let vOut = "v0";
  let aOut = "a0";

  if (clips.length > 1) {
    if (useXfade) {
      let curV = "v0";
      let curA = "a0";
      let elapsed = clips[0].durationSec;
      for (let i = 1; i < clips.length; i++) {
        const isChained = Boolean(clips[i].continueFromPrev);
        const clipDur = isChained
          ? Math.max(0.1, clips[i].durationSec - ONE_FRAME_SEC)
          : clips[i].durationSec;
        const nextV = `xv${i}`;
        if (isChained) {
          filters.push(`[${curV}][v${i}]concat=n=2:v=1:a=0,fps=24[${nextV}]`);
          curV = nextV;
          if (!muteAudio) {
            const nextA = `xa${i}`;
            filters.push(`[${curA}][a${i}]concat=n=2:v=0:a=1[${nextA}]`);
            curA = nextA;
          }
          elapsed += clipDur;
        } else {
          const offset = Math.max(0, elapsed - effectiveTransSec);
          filters.push(
            `[${curV}][v${i}]xfade=transition=${transition}:duration=${effectiveTransSec.toFixed(3)}:offset=${offset.toFixed(3)}[${nextV}]`
          );
          curV = nextV;
          if (!muteAudio) {
            const nextA = `xa${i}`;
            filters.push(
              `[${curA}][a${i}]acrossfade=d=${effectiveTransSec.toFixed(3)}:c1=tri:c2=tri[${nextA}]`
            );
            curA = nextA;
          }
          elapsed = offset + clipDur;
        }
      }
      vOut = curV;
      aOut = curA;
    } else {
      const vInputs = clips.map((_, i) => `[v${i}]`).join("");
      filters.push(`${vInputs}concat=n=${clips.length}:v=1:a=0[vcat]`);
      vOut = "vcat";
      if (!muteAudio) {
        const aInputs = clips.map((_, i) => `[a${i}]`).join("");
        filters.push(`${aInputs}concat=n=${clips.length}:v=0:a=1[acat]`);
        aOut = "acat";
      }
    }
  }

  if (hasBgm) {
    const bgmIdx = clips.length;
    const estDur =
      totalDurationSec && totalDurationSec > 0
        ? totalDurationSec
        : clips.reduce((sum, c) => sum + c.durationSec, 0);
    const fadeStart = Math.max(0, estDur - 0.8);
    const safeVol = Math.max(0, Math.min(2, bgmVolume));
    filters.push(
      `[${bgmIdx}:a]aresample=32000,aformat=channel_layouts=stereo,atrim=0:${estDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=${safeVol.toFixed(3)},afade=t=out:st=${fadeStart.toFixed(3)}:d=0.8[bgm_base]`
    );
    if (bgmDucking) {
      filters.push(`[${aOut}]asplit=2[voice_sc][voice_mix]`);
      filters.push(
        `[bgm_base][voice_sc]sidechaincompress=threshold=0.03:ratio=4:attack=120:release=450[bgm_ducked]`
      );
      filters.push(
        `[voice_mix][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[amix]`
      );
    } else {
      filters.push(
        `[${aOut}][bgm_base]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[amix]`
      );
    }
    aOut = "amix";
  }

  const workDir = path.dirname(outVideoPath);
  const toFilterRel = (p: string) => {
    const rel = path.relative(workDir, p);
    return !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : p;
  };

  if (burnSubtitles && assPath) {
    const escaped = escapeFfmpegFilterPath(toFilterRel(assPath));
    filters.push(`[${vOut}]ass='${escaped}'[vsub]`);
    vOut = "vsub";
  } else if (burnSubtitles && srtPath) {
    const escaped = escapeFfmpegFilterPath(toFilterRel(srtPath));
    const style =
      "FontName=PingFang SC,FontSize=14,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=1.5,Shadow=0.8,Alignment=2,MarginV=20";
    filters.push(
      `[${vOut}]subtitles='${escaped}':charenc=UTF-8:force_style='${style}'[vsub]`
    );
    vOut = "vsub";
  }

  cmd.push(
    "-filter_complex",
    filters.join(";"),
    "-map",
    `[${vOut}]`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "18",
    "-movflags",
    "+faststart"
  );

  if (muteAudio) {
    cmd.push("-an");
  } else {
    cmd.push("-map", `[${aOut}]`, "-c:a", "aac", "-b:a", "192k");
  }

  cmd.push(outVideoPath);

  const proc = Bun.spawn(cmd, {
    cwd: workDir,
    stdout: "ignore",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      proc.kill("SIGKILL");
    } catch {
      // Ignore already exited.
    }
  }, FFMPEG_TIMEOUT_MS);
  try {
    const [stderr, exitCode] = await Promise.all([
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (timedOut) {
      throw new Error(`ffmpeg 合成超时（超过 ${Math.round(FFMPEG_TIMEOUT_MS / 60_000)} 分钟）`);
    }
    if (exitCode !== 0) {
      const tail = stderr.trim().split("\n").slice(-25).join("\n");
      throw new Error(`ffmpeg 合成失败 (exit ${exitCode}): ${tail}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function runFfmpegStitch(options: {
  clips: ProbedClip[];
  outVideoPath: string;
  srtPath?: string | null;
  assPath?: string | null;
  muteAudio: boolean;
  normalizeAudio?: boolean;
  bgmPath?: string | null;
  bgmVolume?: number;
  bgmDucking?: boolean;
  totalDurationSec?: number;
  burnSubtitles: boolean;
  transition: StitchTransition;
  effectiveTransSec: number;
}): Promise<void> {
  if (options.clips.length <= STITCH_CHUNK_SIZE) {
    return runFfmpegStitchSinglePass(options);
  }

  // Two-stage chunked stitch for long episodes (>20 clips) to bound ffmpeg RAM/FD usage.
  const workDir = path.dirname(options.outVideoPath);
  const chunkClips: ProbedClip[] = [];
  for (let start = 0; start < options.clips.length; start += STITCH_CHUNK_SIZE) {
    const slice = options.clips.slice(start, start + STITCH_CHUNK_SIZE);
    const chunkPath = path.join(workDir, `chunk_${chunkClips.length}.mp4`);
    await runFfmpegStitchSinglePass({
      clips: slice,
      outVideoPath: chunkPath,
      muteAudio: options.muteAudio,
      normalizeAudio: options.normalizeAudio,
      bgmPath: null,
      burnSubtitles: false,
      transition: options.transition,
      effectiveTransSec: options.effectiveTransSec,
    });
    const info = await probeClip(chunkPath);
    chunkClips.push({
      shotId: `chunk_${chunkClips.length}`,
      shotName: `chunk_${chunkClips.length}`,
      subtitle: "",
      continueFromPrev: false,
      generationId: `chunk_${chunkClips.length}`,
      assetId: `chunk_${chunkClips.length}`,
      filePath: chunkPath,
      ...info,
    });
  }

  await runFfmpegStitchSinglePass({
    clips: chunkClips,
    outVideoPath: options.outVideoPath,
    srtPath: options.srtPath,
    assPath: options.assPath,
    muteAudio: options.muteAudio,
    normalizeAudio: false,
    bgmPath: options.bgmPath,
    bgmVolume: options.bgmVolume,
    bgmDucking: options.bgmDucking,
    totalDurationSec: options.totalDurationSec,
    burnSubtitles: options.burnSubtitles,
    transition: options.transition,
    effectiveTransSec: options.effectiveTransSec,
  });
}

export async function stitchEpisode(
  db: AppDb,
  episodeId: string,
  req: StitchEpisodeRequest
): Promise<{ exportInfo: EpisodeExport; skipped: SkippedShot[] }> {
  const ep = await db.query.episodes.findFirst({
    where: eq(episodes.id, episodeId),
  });
  if (!ep) {
    throw new Error("Episode not found");
  }

  const project = await db.query.projects.findFirst({
    where: eq(projects.id, ep.projectId),
  });
  const projectDefaults = project
    ? parseJson<VideoDefaults>(project.defaultsJson, {})
    : {};
  const prevExport = ep.lastExportJson
    ? parseJson<EpisodeExport | null>(ep.lastExportJson, null)
    : null;
  const resolvedSubtitleStyle: SubtitleStyle = resolveSubtitleStyle(
    req.subtitleStyle,
    prevExport?.subtitleStyle,
    projectDefaults.subtitleStyle
  );

  // Persist any updated subtitles sent with the stitch request (scoped to this episode)
  if (req.subtitles && Object.keys(req.subtitles).length > 0) {
    const now = nowIso();
    for (const [shotId, subtitle] of Object.entries(req.subtitles)) {
      await db
        .update(shots)
        .set({ subtitle, updatedAt: now })
        .where(and(eq(shots.id, shotId), eq(shots.episodeId, episodeId)));
    }
  }

  const sceneRows = await listEpisodeScenes(db, episodeId);
  const sceneOrderMap = new Map(sceneRows.map((s, idx) => [s.id, idx]));
  const rawShotRows = await db
    .select()
    .from(shots)
    .where(eq(shots.episodeId, episodeId))
    .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
  const shotRows =
    sceneRows.length > 1
      ? [...rawShotRows].sort((a, b) => {
          const sa = a.sceneId ? (sceneOrderMap.get(a.sceneId) ?? 9999) : 9999;
          const sb = b.sceneId ? (sceneOrderMap.get(b.sceneId) ?? 9999) : 9999;
          if (sa !== sb) return sa - sb;
          return a.sortOrder - b.sortOrder;
        })
      : rawShotRows;

  const storyboard = ep.storyboardJson
    ? parseJson<EpisodeStoryboard | null>(ep.storyboardJson, null)
    : null;
  const canvas = await getMergedEpisodeCanvas(db, episodeId, ep.canvasJson);

  const orderedShots = orderEpisodeShots(shotRows, storyboard, req.shotIds);
  const activeVersionMap = findActiveVersionByShotId(canvas);

  const shotIds = orderedShots.map((s) => s.id);
  const genRows =
    shotIds.length > 0
      ? await db
          .select()
          .from(generations)
          .where(inArray(generations.shotId, shotIds))
          .orderBy(asc(generations.createdAt))
      : [];

  const assetIds = Array.from(
    new Set(genRows.map((g) => g.assetId).filter((id): id is string => Boolean(id)))
  );
  const assetRows =
    assetIds.length > 0
      ? await db.select().from(assets).where(inArray(assets.id, assetIds))
      : [];
  const assetById = new Map(assetRows.map((a) => [a.id, a]));

  const assetStore = getAssetStore();
  const resolvedClips: ResolvedClip[] = [];
  const skipped: SkippedShot[] = [];

  for (const shot of orderedShots) {
    const doneGens = genRows.filter(
      (g) =>
        g.shotId === shot.id &&
        g.status === "done" &&
        g.assetId &&
        !g.discardedAt
    );
    if (doneGens.length === 0) {
      skipped.push({ shotId: shot.id, shotName: shot.name, reason: "暂无可用视频" });
      continue;
    }

    const activeId = activeVersionMap.get(shot.id);
    const chosen =
      (activeId ? doneGens.find((g) => g.id === activeId) : undefined) ??
      doneGens[doneGens.length - 1];
    const asset = chosen.assetId ? assetById.get(chosen.assetId) : undefined;
    if (!asset) {
      skipped.push({ shotId: shot.id, shotName: shot.name, reason: "视频资产记录缺失" });
      continue;
    }

    const filePath = await assetStore.ensureLocalFile(asset.relPath);
    if (!filePath) {
      skipped.push({ shotId: shot.id, shotName: shot.name, reason: "视频文件不存在" });
      continue;
    }

    resolvedClips.push({
      shotId: shot.id,
      shotName: shot.name,
      subtitle: shot.subtitle,
      continueFromPrev: Boolean(shot.continueFromPrev),
      generationId: chosen.id,
      assetId: asset.id,
      filePath,
    });
  }

  if (resolvedClips.length === 0) {
    throw new Error("当前分集没有可合成的已完成视频");
  }

  const probedClips: ProbedClip[] = [];
  for (const clip of resolvedClips) {
    const info = await probeClip(clip.filePath);
    probedClips.push({ ...clip, ...info });
  }

  const { cues, totalDurationSec, effectiveTransSec } = computeTimelineCues(
    probedClips,
    req.transition,
    req.transitionSec
  );

  const srtContent = buildSrt(cues);
  const hasSubtitles = srtContent.trim().length > 0;
  const now = nowIso();
  const stitchTmpDir = path.join(getRunsDir(), `stitch-${newId("st")}`);
  fs.mkdirSync(stitchTmpDir, { recursive: true });

  let srtAssetId: string | null = null;
  let srtUrl: string | null = null;
  let srtAbsPath: string | null = null;
  let assAbsPath: string | null = null;

  try {
    if (hasSubtitles) {
      srtAssetId = newId("ast");
      const srtRelPath = `${srtAssetId}.srt`;
      srtAbsPath = path.join(stitchTmpDir, srtRelPath);
      await Bun.write(srtAbsPath, srtContent);
      const srtSize = await assetStore.putFromFile(
        srtRelPath,
        srtAbsPath,
        "application/x-subrip"
      );
      await db.insert(assets).values({
        id: srtAssetId,
        filename: `${ep.name}-subtitles.srt`,
        mimeType: "application/x-subrip",
        size: srtSize,
        relPath: srtRelPath,
        createdAt: now,
      });
      srtUrl = `/api/assets/${srtAssetId}/file`;

      if (req.burnSubtitles) {
        const isPortrait = probedClips[0].height > probedClips[0].width;
        const effectiveSubStyle = resolveSubtitleStyle(
          req.subtitleStyle,
          prevExport?.subtitleStyle,
          projectDefaults.subtitleStyle,
          isPortrait ? VERTICAL_SHORT_DRAMA_SUBTITLE_STYLE : undefined
        );
        assAbsPath = path.join(stitchTmpDir, `${srtAssetId}.ass`);
        const assContent = buildAss(cues, {
          width: probedClips[0].width,
          height: probedClips[0].height,
          style: effectiveSubStyle,
        });
        await Bun.write(assAbsPath, assContent);
      }
    }

    let bgmPath: string | null = null;
    const effectiveBgmAssetId =
      req.bgmAssetId ??
      sceneRows.find((s) => Boolean(s.bgmAssetId))?.bgmAssetId ??
      null;
    const effectiveBgmVolume =
      req.bgmAssetId !== undefined
        ? req.bgmVolume
        : (sceneRows.find((s) => Boolean(s.bgmAssetId))?.bgmVolume ??
          req.bgmVolume);
    if (!req.muteAudio && effectiveBgmAssetId) {
      const bgmRow = await db.query.assets.findFirst({
        where: eq(assets.id, effectiveBgmAssetId),
      });
      if (bgmRow) {
        bgmPath = await assetStore.ensureLocalFile(bgmRow.relPath);
      }
    }

    const videoAssetId = newId("ast");
    const videoRelPath = `${videoAssetId}.mp4`;
    const videoTmpPath = path.join(stitchTmpDir, videoRelPath);

    await runFfmpegStitch({
      clips: probedClips,
      outVideoPath: videoTmpPath,
      srtPath: srtAbsPath,
      assPath: assAbsPath,
      muteAudio: req.muteAudio,
      normalizeAudio: req.normalizeAudio,
      bgmPath,
      bgmVolume: effectiveBgmVolume,
      bgmDucking: req.bgmDucking,
      totalDurationSec,
      burnSubtitles: req.burnSubtitles && hasSubtitles,
      transition: req.transition,
      effectiveTransSec,
    });

    const videoSize = await assetStore.putFromFile(
      videoRelPath,
      videoTmpPath,
      "video/mp4",
      { move: true }
    );
    const suffix = req.muteAudio ? "-muted" : "";
    await db.insert(assets).values({
      id: videoAssetId,
      filename: `${ep.name}-stitched${suffix}.mp4`,
      mimeType: "video/mp4",
      size: videoSize,
      relPath: videoRelPath,
      createdAt: now,
    });

    const exportInfo: EpisodeExport = {
      videoAssetId,
      videoUrl: `/api/assets/${videoAssetId}/file`,
      srtAssetId,
      srtUrl,
      durationSec: Math.round(totalDurationSec * 100) / 100,
      clipCount: probedClips.length,
      skippedCount: skipped.length,
      muteAudio: req.muteAudio,
      burnSubtitles: req.burnSubtitles && hasSubtitles,
      transition: req.transition,
      transitionSec: effectiveTransSec,
      subtitleStyle: resolvedSubtitleStyle,
      createdAt: now,
    };

    await db
      .update(episodes)
      .set({
        lastExportJson: JSON.stringify(exportInfo),
        updatedAt: now,
      })
      .where(eq(episodes.id, episodeId));

    if (project) {
      const nextProjectDefaults: VideoDefaults = {
        ...projectDefaults,
        subtitleStyle: resolvedSubtitleStyle,
      };
      await db
        .update(projects)
        .set({
          defaultsJson: JSON.stringify(nextProjectDefaults),
          updatedAt: now,
        })
        .where(eq(projects.id, project.id));
    }

    return { exportInfo, skipped };
  } finally {
    fs.rmSync(stitchTmpDir, { recursive: true, force: true });
  }
}
