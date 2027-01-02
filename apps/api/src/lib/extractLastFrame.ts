import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  orderEpisodeShots,
  readImageEdgeAnchor,
  stripShotOrderPrefix,
  type Asset,
  type CanvasData,
  type CanvasEdge,
  type CanvasNode,
} from "@storyloom/shared";
import { asc, eq } from "drizzle-orm";
import type { AppDb } from "../db";
import { assets, episodes, generations, shots } from "../db/schema";
import { toAssetDto } from "./assets";
import { getAssetStore } from "./assetStore";
import { newId, nowIso, parseJson } from "./ids";
import { getMergedEpisodeCanvas, listEpisodeScenes } from "./sceneCanvas";
import { findActiveVersionByShotId } from "./stitch";
import { toShotDto } from "./storyboardSync";

export type ExtractLastFrameAction =
  | "attach_next"
  | "create_next"
  | "extract_only";

export interface ExtractLastFrameInput {
  shotId: string;
  action: ExtractLastFrameAction;
  generationId?: string;
  targetShotId?: string;
}

export interface ExtractLastFrameResult {
  asset: Asset;
  sourceShotId: string;
  sourceGenerationId: string;
  targetShot: ReturnType<typeof toShotDto> | null;
  createdShot: boolean;
}

/**
 * Extract the exact final video frame from a local video file to a PNG file using ffmpeg.
 */
export async function extractLastFrameToPng(
  videoPath: string,
  outPngPath: string
): Promise<void> {
  const proc = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-sseof",
      "-0.3",
      "-i",
      videoPath,
      "-update",
      "1",
      "-q:v",
      "1",
      outPngPath,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );
  const [stderr, exitCode] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0 || !fs.existsSync(outPngPath) || fs.statSync(outPngPath).size === 0) {
    const tail = stderr.trim().split("\n").slice(-6).join("\n");
    throw new Error(`ffmpeg 提取尾帧失败 (exit ${exitCode}): ${tail}`);
  }
}

function makeCanvasId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function extractShotLastFrame(
  db: AppDb,
  input: ExtractLastFrameInput
): Promise<ExtractLastFrameResult> {
  const sourceShot = await db.query.shots.findFirst({
    where: eq(shots.id, input.shotId),
  });
  if (!sourceShot) {
    throw new Error("Shot not found");
  }

  const ep = await db.query.episodes.findFirst({
    where: eq(episodes.id, sourceShot.episodeId),
  });
  if (!ep) {
    throw new Error("Episode not found");
  }

  const canvas = await getMergedEpisodeCanvas(db, ep.id, ep.canvasJson);
  const doneGens = (
    await db
      .select()
      .from(generations)
      .where(eq(generations.shotId, sourceShot.id))
      .orderBy(asc(generations.createdAt))
  ).filter((g) => g.status === "done" && Boolean(g.assetId) && !g.discardedAt);

  if (doneGens.length === 0) {
    throw new Error("该镜头暂无已生成的视频，无法提取尾帧");
  }

  const activeMap = findActiveVersionByShotId(canvas);
  const preferredGenId = input.generationId ?? activeMap.get(sourceShot.id);
  const chosenGen =
    (preferredGenId
      ? doneGens.find((g) => g.id === preferredGenId)
      : undefined) ?? doneGens[doneGens.length - 1];

  const videoAsset = chosenGen.assetId
    ? await db.query.assets.findFirst({
        where: eq(assets.id, chosenGen.assetId),
      })
    : null;
  if (!videoAsset) {
    throw new Error("源视频资产记录缺失");
  }

  const assetStore = getAssetStore();
  const localVideoPath = await assetStore.ensureLocalFile(videoAsset.relPath);
  if (!localVideoPath) {
    throw new Error("源视频文件不存在");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "storyloom-lastframe-"));
  const tmpPng = path.join(tmpDir, "last_frame.png");
  let pngBytes: Buffer;
  try {
    await extractLastFrameToPng(localVideoPath, tmpPng);
    pngBytes = fs.readFileSync(tmpPng);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const now = nowIso();
  const assetId = newId("ast");
  const filename = `last_frame_${sourceShot.id}.png`;
  const relPath = `${assetId}.png`;
  await assetStore.put(relPath, pngBytes, "image/png");
  const assetRow = {
    id: assetId,
    filename,
    mimeType: "image/png",
    size: pngBytes.byteLength,
    relPath,
    createdAt: now,
  };
  await db.insert(assets).values(assetRow);
  const assetDto = toAssetDto(assetRow);

  if (input.action === "extract_only") {
    return {
      asset: assetDto,
      sourceShotId: sourceShot.id,
      sourceGenerationId: chosenGen.id,
      targetShot: null,
      createdShot: false,
    };
  }

  const rawEpisodeShots = await db
    .select()
    .from(shots)
    .where(eq(shots.episodeId, ep.id))
    .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
  const sceneRows = await listEpisodeScenes(db, ep.id);
  const episodeShots = orderEpisodeShots(rawEpisodeShots, { scenes: sceneRows });

  const sourceIdx = episodeShots.findIndex((s) => s.id === sourceShot.id);
  let nodes: CanvasNode[] = [...canvas.nodes];
  let edges: CanvasEdge[] = [...canvas.edges];

  const findShotNode = (shotId: string) =>
    nodes.find((n) => n.type === "shot" && n.data?.shotId === shotId);

  let targetRow: typeof shots.$inferSelect | null = null;
  let createdShot = false;

  if (input.action === "attach_next") {
    if (input.targetShotId) {
      targetRow =
        episodeShots.find((s) => s.id === input.targetShotId) ?? null;
    } else if (sourceIdx >= 0 && sourceIdx + 1 < episodeShots.length) {
      targetRow = episodeShots[sourceIdx + 1];
    }
    if (!targetRow) {
      throw new Error("未找到下一镜，可改用「提取尾帧并新建接力镜」");
    }

    await db
      .update(shots)
      .set({
        continueFromPrev: true,
        mode: "i2v",
        updatedAt: now,
      })
      .where(eq(shots.id, targetRow.id));

    const targetShotNode = findShotNode(targetRow.id);
    if (targetShotNode) {
      // Find & remove any existing first-frame edge feeding into this shot
      const removedFirstSourceIds = new Set<string>();
      let reusedPos: { x: number; y: number } | null = null;
      edges = edges.filter((e) => {
        if (e.target !== targetShotNode.id) return true;
        const srcNode = nodes.find((n) => n.id === e.source);
        if (srcNode?.type !== "image") return true;
        if (readImageEdgeAnchor(e.data).role === "first") {
          removedFirstSourceIds.add(srcNode.id);
          if (!reusedPos) {
            reusedPos = { x: srcNode.position.x, y: srcNode.position.y };
          }
          return false;
        }
        return true;
      });

      // Remove old first-frame image node if it is now completely disconnected
      if (removedFirstSourceIds.size > 0) {
        const stillUsed = new Set(
          edges.flatMap((e) => [e.source, e.target])
        );
        nodes = nodes.filter(
          (n) => !(removedFirstSourceIds.has(n.id) && !stillUsed.has(n.id))
        );
      }

      // If no previous first-frame slot existed, place cleanly to the left of other keyframes
      if (!reusedPos) {
        const otherLinkedImgs = edges
          .filter((e) => e.target === targetShotNode.id)
          .map((e) => nodes.find((n) => n.id === e.source))
          .filter((n): n is CanvasNode => n?.type === "image");
        if (otherLinkedImgs.length > 0) {
          const minX = Math.min(...otherLinkedImgs.map((n) => n.position.x));
          reusedPos = {
            x: Math.round(minX - 220),
            y: Math.round(otherLinkedImgs[0].position.y),
          };
        } else {
          reusedPos = {
            x: Math.round(targetShotNode.position.x - 320),
            y: Math.round(targetShotNode.position.y - 7),
          };
        }
      }

      const imgNodeId = makeCanvasId("n_img");
      nodes.push({
        id: imgNodeId,
        type: "image",
        position: reusedPos,
        data: {
          label: `${sourceShot.name} 尾帧`,
          assetId: assetDto.id,
          assetUrl: assetDto.url,
          extractedFromShotId: sourceShot.id,
          extractedFromLabel: sourceShot.name,
        },
      });
      edges.push({
        id: makeCanvasId("e"),
        source: imgNodeId,
        target: targetShotNode.id,
        data: { frameRole: "first" },
      });
    }

    targetRow =
      (await db.query.shots.findFirst({ where: eq(shots.id, targetRow.id) })) ??
      targetRow;
  } else {
    // create_next: insert a new chained shot right after sourceShot
    const newShotId = newId("sht");
    const baseTitle = stripShotOrderPrefix(sourceShot.name);
    const insertIdx = sourceIdx >= 0 ? sourceIdx + 1 : episodeShots.length;
    const newRow: typeof shots.$inferInsert = {
      id: newShotId,
      episodeId: ep.id,
      sortOrder: insertIdx,
      name: `${baseTitle} · 接力续段`,
      imagePrompt: "",
      keyframePromptsJson: JSON.stringify([{ role: "first", prompt: "" }]),
      projectAssetIdsJson: sourceShot.projectAssetIdsJson,
      prompt: "",
      subtitle: "",
      mode: "i2v",
      modeManual: false,
      seed: Math.floor(1000 + Math.random() * 9000),
      seedLocked: false,
      continueFromPrev: true,
      length: sourceShot.length ?? 192,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(shots).values(newRow);

    // Re-index sortOrder cleanly so the inserted shot sits right after sourceShot
    const reorderedIds = [
      ...episodeShots.slice(0, insertIdx).map((s) => s.id),
      newShotId,
      ...episodeShots.slice(insertIdx).map((s) => s.id),
    ];
    for (let i = 0; i < reorderedIds.length; i++) {
      await db
        .update(shots)
        .set({ sortOrder: i, updatedAt: now })
        .where(eq(shots.id, reorderedIds[i]));
    }

    const srcShotNode = findShotNode(sourceShot.id);
    const baseX = srcShotNode ? srcShotNode.position.x : 1140;
    const maxY = nodes.reduce((m, n) => Math.max(m, n.position.y), 80);
    const newY = Math.round(maxY + 270);

    const imgNodeId = makeCanvasId("n_img");
    const shotNodeId = makeCanvasId("n_shot");
    const vidNodeId = makeCanvasId("n_vid");

    nodes.push(
      {
        id: imgNodeId,
        type: "image",
        position: { x: Math.round(baseX - 320), y: newY },
        data: {
          label: `${sourceShot.name} 尾帧`,
          assetId: assetDto.id,
          assetUrl: assetDto.url,
          extractedFromShotId: sourceShot.id,
          extractedFromLabel: sourceShot.name,
        },
      },
      {
        id: shotNodeId,
        type: "shot",
        position: { x: baseX, y: newY },
        data: { shotId: newShotId },
      },
      {
        id: vidNodeId,
        type: "video",
        position: { x: Math.round(baseX + 340), y: Math.round(newY - 25) },
        data: { label: `${baseTitle} · 接力续段` },
      }
    );
    edges.push(
      {
        id: makeCanvasId("e"),
        source: imgNodeId,
        target: shotNodeId,
        data: { frameRole: "first" },
      },
      {
        id: makeCanvasId("e"),
        source: shotNodeId,
        target: vidNodeId,
      }
    );

    targetRow =
      (await db.query.shots.findFirst({ where: eq(shots.id, newShotId) })) ??
      null;
    createdShot = true;
  }

  await db
    .update(episodes)
    .set({
      canvasJson: JSON.stringify({ ...canvas, nodes, edges }),
      updatedAt: now,
    })
    .where(eq(episodes.id, ep.id));

  return {
    asset: assetDto,
    sourceShotId: sourceShot.id,
    sourceGenerationId: chosenGen.id,
    targetShot: targetRow ? toShotDto(targetRow) : null,
    createdShot,
  };
}
