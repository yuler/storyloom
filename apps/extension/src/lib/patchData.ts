import type {
  EpisodeKeyframeSlot,
  ExtractedImage,
  FrameAnchorRole,
  ReferenceImageCandidate,
  ScanResult,
  StoryloomCharacter,
  StoryloomCharacterImage,
  StoryloomEpisodeDetail,
  StoryloomProject,
  StoryloomProjectAsset,
} from "./types.ts";
import {
  buildShotContinuityInstruction,
  type ShotContinuityContext,
} from "./patchSetup.ts";
import { canonicalImageKey } from "./url.ts";

export const PATCH_BATCH_SOFT_LIMIT = 8;

const ROLE_ORDER: Record<FrameAnchorRole, number> = {
  first: 0,
  middle: 1,
  last: 2,
};

const ASSET_KIND_LABELS: Record<string, string> = {
  scene: "场景",
  prop: "道具",
  element: "元素",
};

const CHAR_IMAGE_KIND_LABELS: Record<string, string> = {
  portrait: "定妆照",
  avatar: "头像",
  real: "真实照",
};

function readEdgeRole(data?: Record<string, unknown>): FrameAnchorRole {
  const raw = data?.frameRole;
  return raw === "first" || raw === "middle" || raw === "last" ? raw : "first";
}

function formatRoleLabel(role: FrameAnchorRole, position?: number): string {
  if (role === "first") return "首帧";
  if (role === "last") return "尾帧";
  const pos =
    typeof position === "number" && Number.isFinite(position)
      ? Math.max(1, Math.min(99, Math.round(position)))
      : 50;
  return `中间帧 ${pos}%`;
}

export function resolveApiAssetUrl(
  apiUrl: string,
  assetUrl?: string | null,
  assetId?: string | null,
): string | undefined {
  const base = apiUrl.replace(/\/+$/, "");
  const trimmedUrl = assetUrl?.trim();
  if (trimmedUrl) {
    if (/^https?:\/\//i.test(trimmedUrl)) return trimmedUrl;
    return `${base}${trimmedUrl.startsWith("/") ? "" : "/"}${trimmedUrl}`;
  }
  const trimmedId = assetId?.trim();
  if (trimmedId) {
    return `${base}/api/assets/${encodeURIComponent(trimmedId)}/file`;
  }
  return undefined;
}

function dedupeStrings(items: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function inferCharacterIdsFromPrompt(
  prompt: string,
  characters: readonly StoryloomCharacter[],
  project?: StoryloomProject | null,
): string[] {
  if (!prompt.trim() || characters.length === 0) return [];
  const castIds = new Set((project?.cast ?? []).map((c) => c.characterId));
  const pool =
    castIds.size > 0
      ? characters.filter((c) => castIds.has(c.id))
      : characters;
  const matched: string[] = [];
  for (const ch of pool) {
    const name = ch.name.trim();
    if (name && prompt.includes(name)) {
      matched.push(ch.id);
    }
  }
  return matched;
}

/**
 * Extracts ordered keyframe slots with prompts, current image URLs, same-shot first-frame
 * references, and bound character/project-asset IDs for the Patch/Feed panel.
 */
export function extractEpisodeKeyframeSlots(params: {
  episode: StoryloomEpisodeDetail;
  apiUrl: string;
  sceneId?: string;
  characters?: readonly StoryloomCharacter[];
  project?: StoryloomProject | null;
}): EpisodeKeyframeSlot[] {
  const { episode, apiUrl, sceneId, characters = [], project = null } = params;
  const sceneCanvases =
    episode.scenes && episode.scenes.length > 0
      ? episode.scenes
          .filter((sc) => !sceneId || sc.id === sceneId)
          .map((sc) => sc.canvas)
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
      : [];
  const canvasesToScan =
    sceneCanvases.length > 0
      ? sceneCanvases
      : episode.canvas
        ? [episode.canvas]
        : [];
  const nodes = canvasesToScan.flatMap((c) => c.nodes ?? []);
  const edges = canvasesToScan.flatMap((c) => c.edges ?? []);

  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const canvasShotImages = new Map<string, Map<FrameAnchorRole, string>>();
  const canvasShotChars = new Map<string, string[]>();
  const canvasShotAssets = new Map<string, string[]>();

  for (const node of nodes) {
    if (node.type !== "shot") continue;
    const shotId = typeof node.data?.shotId === "string" ? node.data.shotId : "";
    if (!shotId) continue;

    for (const edge of edges) {
      if (edge.target !== node.id) continue;
      const src = nodeById.get(edge.source);
      if (!src) continue;

      if (src.type === "image") {
        const url = resolveApiAssetUrl(
          apiUrl,
          typeof src.data?.assetUrl === "string" ? src.data.assetUrl : undefined,
          typeof src.data?.assetId === "string" ? src.data.assetId : undefined,
        );
        if (url) {
          let roleMap = canvasShotImages.get(shotId);
          if (!roleMap) {
            roleMap = new Map();
            canvasShotImages.set(shotId, roleMap);
          }
          roleMap.set(readEdgeRole(edge.data), url);
        }
      } else if (src.type === "character") {
        const charId =
          typeof src.data?.characterId === "string" ? src.data.characterId : "";
        if (charId) {
          const list = canvasShotChars.get(shotId) ?? [];
          list.push(charId);
          canvasShotChars.set(shotId, list);
        }
      } else if (src.type === "projectAsset") {
        const pasId =
          typeof src.data?.projectAssetId === "string"
            ? src.data.projectAssetId
            : "";
        if (pasId) {
          const list = canvasShotAssets.get(shotId) ?? [];
          list.push(pasId);
          canvasShotAssets.set(shotId, list);
        }
      }
    }
  }

  const slots: EpisodeKeyframeSlot[] = [];
  const coveredShotIds = new Set<string>();

  const sbShots = [...(episode.storyboard?.shots ?? [])].sort(
    (a, b) => a.order - b.order,
  );
  let prevAnchorUrl: string | undefined;
  let prevAnchorLabel: string | undefined;
  let prevShotGroupKey: string | undefined;

  for (const s of sbShots) {
    if (s.syncedShotId) coveredShotIds.add(s.syncedShotId);
    if (s.mode === "ref2va") {
      prevAnchorUrl = undefined;
      prevAnchorLabel = undefined;
      prevShotGroupKey = undefined;
      continue;
    }

    const seq = String(s.order).padStart(2, "0");
    const shortTitle = s.title?.trim();
    const baseLabel = shortTitle ? `镜头 ${seq} · ${shortTitle}` : `镜头 ${seq}`;
    const shotGroupKey = `sb:${s.id}`;
    const boundImgs = s.syncedShotId
      ? canvasShotImages.get(s.syncedShotId)
      : undefined;

    const rawKeyframes =
      s.keyframes && s.keyframes.length > 0
        ? [...s.keyframes].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])
        : [
            {
              role: "first" as const,
              prompt: s.imagePrompt ?? "",
              assetId: s.imageAssetId ?? null,
              assetUrl: s.imageAssetUrl ?? null,
            },
          ];

    const inheritsPrev = Boolean(s.continueFromPrev) && Boolean(prevShotGroupKey);
    const keyframes = inheritsPrev
      ? rawKeyframes.filter((kf) => kf.role !== "first")
      : rawKeyframes;

    const isMulti = rawKeyframes.length > 1;
    let firstFrameUrl: string | undefined = inheritsPrev ? prevAnchorUrl : undefined;
    let firstFrameLabel: string | undefined = inheritsPrev ? prevAnchorLabel : undefined;
    const anchorShotGroupKey = inheritsPrev ? prevShotGroupKey : shotGroupKey;
    let lastFrameUrl: string | undefined;
    let lastFrameLabel: string | undefined;

    for (const kf of keyframes) {
      const roleLabel = formatRoleLabel(kf.role, kf.position);
      const key = kf.role === "first" ? shotGroupKey : `${shotGroupKey}::${kf.role}`;
      const label = isMulti || kf.role !== "first" ? `${baseLabel}（${roleLabel}）` : baseLabel;
      const prompt = (kf.prompt?.trim() || s.imagePrompt?.trim() || "").trim();
      const assetUrl =
        resolveApiAssetUrl(apiUrl, kf.assetUrl, kf.assetId) ||
        (kf.role === "first"
          ? resolveApiAssetUrl(apiUrl, s.imageAssetUrl, s.imageAssetId)
          : undefined) ||
        boundImgs?.get(kf.role);

      if (kf.role === "first") {
        firstFrameUrl = assetUrl;
        firstFrameLabel = label;
      }
      if (kf.role === "last") {
        lastFrameUrl = assetUrl;
        lastFrameLabel = label;
      }

      const explicitChars = [
        ...(s.characterIds ?? []),
        ...(s.syncedShotId ? (canvasShotChars.get(s.syncedShotId) ?? []) : []),
      ];
      const characterIds = dedupeStrings(
        explicitChars.length > 0
          ? explicitChars
          : inferCharacterIdsFromPrompt(prompt, characters, project),
      );
      const projectAssetIds = dedupeStrings([
        ...(s.projectAssetIds ?? []),
        ...(s.syncedShotId ? (canvasShotAssets.get(s.syncedShotId) ?? []) : []),
      ]);

      slots.push({
        key,
        shotGroupKey,
        order: s.order,
        label,
        storyboardShotId: s.id,
        shotId: s.syncedShotId ?? undefined,
        frameRole: kf.role,
        ...(kf.role === "middle" ? { framePosition: kf.position ?? 50 } : {}),
        hasImage: Boolean(assetUrl),
        prompt,
        assetUrl,
        ...(kf.role !== "first" && firstFrameUrl
          ? { firstFrameAssetUrl: firstFrameUrl, firstFrameLabel }
          : {}),
        ...(kf.role !== "first" && anchorShotGroupKey
          ? { anchorShotGroupKey }
          : {}),
        characterIds,
        projectAssetIds,
      });
    }

    prevAnchorUrl = lastFrameUrl ?? firstFrameUrl;
    prevAnchorLabel = lastFrameUrl ? lastFrameLabel : firstFrameLabel;
    prevShotGroupKey = shotGroupKey;
  }

  const orderedShots = [...(episode.shots ?? [])]
    .filter((s) => !sceneId || s.sceneId === sceneId)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  let nextOrder = slots.length > 0 ? Math.max(...slots.map((s) => s.order)) + 1 : 1;
  let prevCanvasAnchorUrl: string | undefined;
  let prevCanvasAnchorLabel: string | undefined;
  let prevCanvasGroupKey: string | undefined;

  for (const shot of orderedShots) {
    if (coveredShotIds.has(shot.id)) continue;
    if (shot.mode === "ref2va") {
      prevCanvasAnchorUrl = undefined;
      prevCanvasAnchorLabel = undefined;
      prevCanvasGroupKey = undefined;
      continue;
    }

    const seq = String(nextOrder).padStart(2, "0");
    const baseLabel = shot.name?.trim() || `镜头 ${seq}`;
    const shotGroupKey = `sht:${shot.id}`;
    const boundImgs = canvasShotImages.get(shot.id);

    const rawKeyframes =
      shot.keyframePrompts && shot.keyframePrompts.length > 0
        ? [...shot.keyframePrompts].sort(
            (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role],
          )
        : [{ role: "first" as const, prompt: shot.imagePrompt ?? "" }];

    const inheritsPrev =
      Boolean(shot.continueFromPrev) && Boolean(prevCanvasGroupKey);
    const keyframes = inheritsPrev
      ? rawKeyframes.filter((kf) => kf.role !== "first")
      : rawKeyframes;

    const isMulti = rawKeyframes.length > 1;
    let firstFrameUrl: string | undefined = inheritsPrev
      ? prevCanvasAnchorUrl
      : undefined;
    let firstFrameLabel: string | undefined = inheritsPrev
      ? prevCanvasAnchorLabel
      : undefined;
    const anchorShotGroupKey = inheritsPrev ? prevCanvasGroupKey : shotGroupKey;
    let lastFrameUrl: string | undefined;
    let lastFrameLabel: string | undefined;

    for (const kf of keyframes) {
      const roleLabel = formatRoleLabel(kf.role, kf.position);
      const key = kf.role === "first" ? shotGroupKey : `${shotGroupKey}::${kf.role}`;
      const label = isMulti || kf.role !== "first" ? `${baseLabel}（${roleLabel}）` : baseLabel;
      const prompt = (kf.prompt?.trim() || shot.imagePrompt?.trim() || "").trim();
      const assetUrl = boundImgs?.get(kf.role);

      if (kf.role === "first") {
        firstFrameUrl = assetUrl;
        firstFrameLabel = label;
      }
      if (kf.role === "last") {
        lastFrameUrl = assetUrl;
        lastFrameLabel = label;
      }

      const explicitChars = canvasShotChars.get(shot.id) ?? [];
      const characterIds = dedupeStrings(
        explicitChars.length > 0
          ? explicitChars
          : inferCharacterIdsFromPrompt(prompt, characters, project),
      );
      const projectAssetIds = dedupeStrings([
        ...(shot.projectAssetIds ?? []),
        ...(canvasShotAssets.get(shot.id) ?? []),
      ]);

      slots.push({
        key,
        shotGroupKey,
        order: nextOrder,
        label,
        shotId: shot.id,
        frameRole: kf.role,
        ...(kf.role === "middle" ? { framePosition: kf.position ?? 50 } : {}),
        hasImage: Boolean(assetUrl),
        prompt,
        assetUrl,
        ...(kf.role !== "first" && firstFrameUrl
          ? { firstFrameAssetUrl: firstFrameUrl, firstFrameLabel }
          : {}),
        ...(kf.role !== "first" && anchorShotGroupKey
          ? { anchorShotGroupKey }
          : {}),
        characterIds,
        projectAssetIds,
      });
    }
    prevCanvasAnchorUrl = lastFrameUrl ?? firstFrameUrl;
    prevCanvasAnchorLabel = lastFrameUrl ? lastFrameLabel : firstFrameLabel;
    prevCanvasGroupKey = shotGroupKey;
    nextOrder += 1;
  }

  return slots;
}

function pickPrimaryCharacterImage(
  character: StoryloomCharacter,
  preferredImageId?: string | null,
): StoryloomCharacterImage | undefined {
  const images = character.images ?? [];
  if (images.length === 0) return undefined;
  if (preferredImageId) {
    const exact = images.find((img) => img.id === preferredImageId);
    if (exact) return exact;
  }
  const portraits = images.filter((img) => img.kind === "portrait");
  const defaultPortrait = portraits.find((img) => img.isDefault);
  if (defaultPortrait) return defaultPortrait;
  if (portraits[0]) return portraits[0];

  const avatars = images.filter((img) => img.kind === "avatar");
  if (avatars[0]) return avatars[0];

  return images[0];
}

/**
 * Resolves selectable reference image candidates for one or more target keyframe slots.
 * Character portraits and scene/prop assets default to OFF because Step 1 already fed them
 * up front; for middle/last frames belonging to a single shot anchor, the same-shot first
 * frame (or chained previous anchor) defaults to ON so Gemini locks camera & layout as 图1.
 */
export function resolveReferenceCandidates(params: {
  targetSlots: readonly EpisodeKeyframeSlot[];
  characters: readonly StoryloomCharacter[];
  projectAssets: readonly StoryloomProjectAsset[];
  project?: StoryloomProject | null;
  apiUrl: string;
}): ReferenceImageCandidate[] {
  const { targetSlots, characters, projectAssets, project, apiUrl } = params;
  if (targetSlots.length === 0) return [];

  const candidates: ReferenceImageCandidate[] = [];
  const charById = new Map(characters.map((c) => [c.id, c]));
  const pasById = new Map(projectAssets.map((a) => [a.id, a]));
  const castPortraitMap = new Map(
    (project?.cast ?? []).map((c) => [c.characterId, c.portraitImageId]),
  );

  const lockFirstFrameForFollowup = targetSlots.some(
    (slot) =>
      (slot.frameRole === "middle" || slot.frameRole === "last") &&
      Boolean(slot.firstFrameAssetUrl),
  );
  const distinctAnchorKeys = new Set(
    targetSlots.map((slot) => slot.anchorShotGroupKey ?? slot.shotGroupKey),
  );
  const autoSelectFirstFrame =
    lockFirstFrameForFollowup && distinctAnchorKeys.size === 1;

  const firstFrameCandidates: ReferenceImageCandidate[] = [];
  const seenFirstFrames = new Set<string>();
  for (const slot of targetSlots) {
    if (!slot.firstFrameAssetUrl) continue;
    const dedupeKey = slot.anchorShotGroupKey ?? slot.shotGroupKey;
    if (seenFirstFrames.has(dedupeKey)) continue;
    seenFirstFrames.add(dedupeKey);
    const isFollowupSlot =
      slot.frameRole === "middle" || slot.frameRole === "last";
    firstFrameCandidates.push({
      id: `first:${dedupeKey}`,
      kind: "first_frame",
      label:
        targetSlots.length === 1
          ? slot.anchorShotGroupKey && slot.anchorShotGroupKey !== slot.shotGroupKey
            ? `前段锚点·${slot.firstFrameLabel ?? "首帧"}`
            : "同镜首帧"
          : `首帧·${slot.firstFrameLabel ?? slot.label}`,
      sublabel: isFollowupSlot
        ? "主底图·锁定机位与背景布局"
        : "锁定机位与坐姿",
      assetUrl: slot.firstFrameAssetUrl,
      defaultSelected: autoSelectFirstFrame,
    });
  }

  // Put first_frame first when available for middle/last slots so manual rescue pins it as 图1.
  if (lockFirstFrameForFollowup) {
    candidates.push(...firstFrameCandidates);
  }

  const charIds = dedupeStrings(targetSlots.flatMap((s) => s.characterIds));
  for (const charId of charIds) {
    const ch = charById.get(charId);
    if (!ch || !ch.images || ch.images.length === 0) continue;

    const primary = pickPrimaryCharacterImage(ch, castPortraitMap.get(charId));
    if (primary) {
      const url = resolveApiAssetUrl(apiUrl, primary.assetUrl, primary.assetId);
      if (url) {
        const kindLabel = CHAR_IMAGE_KIND_LABELS[primary.kind] ?? primary.kind;
        candidates.push({
          id: `char:${ch.id}:${primary.id}`,
          kind: "character",
          label: `角色·${ch.name}`,
          sublabel: primary.label?.trim() || kindLabel,
          assetUrl: url,
          defaultSelected: false,
          characterId: ch.id,
          isSecondary: false,
        });
      }
    }

    for (const img of ch.images) {
      if (primary && img.id === primary.id) continue;
      const url = resolveApiAssetUrl(apiUrl, img.assetUrl, img.assetId);
      if (!url) continue;
      const kindLabel = CHAR_IMAGE_KIND_LABELS[img.kind] ?? img.kind;
      candidates.push({
        id: `char:${ch.id}:${img.id}`,
        kind: "character",
        label: `角色·${ch.name}`,
        sublabel: img.label?.trim() || kindLabel,
        assetUrl: url,
        defaultSelected: false,
        characterId: ch.id,
        isSecondary: true,
      });
    }
  }

  const pasIds = dedupeStrings(targetSlots.flatMap((s) => s.projectAssetIds));
  for (const pasId of pasIds) {
    const pas = pasById.get(pasId);
    const images = pas?.images ?? [];
    if (!pas || images.length === 0) continue;
    const chosen = images.find((i) => i.isDefault) ?? images[0]!;
    const url = resolveApiAssetUrl(apiUrl, chosen.assetUrl, undefined);
    if (!url) continue;
    const kindLabel = ASSET_KIND_LABELS[pas.kind] ?? "素材";
    candidates.push({
      id: `pas:${pas.id}:${chosen.id}`,
      kind: "project_asset",
      label: `${kindLabel}·${pas.name}`,
      sublabel: kindLabel,
      assetUrl: url,
      defaultSelected: false,
    });
  }

  if (!lockFirstFrameForFollowup) {
    candidates.push(...firstFrameCandidates);
  }

  // Current image toggle (single-frame local micro-edit)
  if (targetSlots.length === 1 && targetSlots[0]?.assetUrl) {
    candidates.push({
      id: `current:${targetSlots[0].key}`,
      kind: "current_image",
      label: "当前旧图",
      sublabel: "局部微调改图",
      assetUrl: targetSlots[0].assetUrl,
      defaultSelected: false,
    });
  }

  return candidates;
}

/**
 * Builds the Gemini prompt text for either single-frame patching or small-batch generation,
 * automatically annotating attached reference images (when manually selected) and
 * injecting shot-number + scene-element continuity rules.
 */
export function buildGeminiPatchPrompt(params: {
  slots: readonly EpisodeKeyframeSlot[];
  selectedRefs: readonly ReferenceImageCandidate[];
  refineNote?: string;
  continuity?: ShotContinuityContext;
  continuityBySlotKey?: ReadonlyMap<string, ShotContinuityContext>;
}): string {
  const { slots, selectedRefs, continuity, continuityBySlotKey } = params;
  const refineNote = (params.refineNote ?? "").trim();
  if (slots.length === 0) return "";

  const lines: string[] = [];

  const firstFrameRefIdx = selectedRefs.findIndex((r) => r.kind === "first_frame");
  const isFollowupLock =
    firstFrameRefIdx >= 0 &&
    slots.some((s) => s.frameRole === "middle" || s.frameRole === "last");

  if (selectedRefs.length > 0) {
    lines.push("【附件参考图说明】");
    selectedRefs.forEach((ref, idx) => {
      const desc =
        ref.kind === "character"
          ? `${ref.label}（保持人物发型、服装与外观一致）`
          : ref.kind === "project_asset"
            ? `${ref.label}（保持场景/道具视觉一致）`
            : ref.kind === "first_frame"
              ? isFollowupLock
                ? `${ref.label}（主底图：严格锁定同一机位轴线、透视关系与背景布局）`
                : `${ref.label}（保持同一机位、环境光线与角色位置衔接）`
              : `${ref.label}（待局部修改的原图）`;
      lines.push(`- 图${idx + 1}：${desc}`);
    });
    lines.push("");
  }

  const hasCurrentImage = selectedRefs.some((r) => r.kind === "current_image");

  if (slots.length === 1) {
    const slot = slots[0]!;
    const slotContinuity = continuity ?? continuityBySlotKey?.get(slot.key);
    if (hasCurrentImage && refineNote) {
      lines.push(
        `请基于附件中的「当前旧图」进行局部微调，不要大改构图与画风，重点修改：${refineNote}`,
      );
      if (slot.prompt) {
        lines.push("");
        lines.push(`原镜头参考描述（${slot.label}）：`);
        lines.push(slot.prompt);
      }
    } else if (hasCurrentImage) {
      lines.push(
        `请参考附件中的「当前旧图」与角色/场景参考图，修正画面细节使其严格符合以下镜头描述（${slot.label}）：`,
      );
      lines.push(slot.prompt);
    } else if (isFollowupLock) {
      if (slotContinuity) {
        lines.push(
          buildShotContinuityInstruction(slotContinuity, {
            hasFirstFrameRef: true,
          }),
        );
        lines.push("");
      }
      if (refineNote) {
        lines.push(`【特别微调要求】${refineNote}`);
        lines.push("");
      }
      lines.push(
        `请严格以图${firstFrameRefIdx + 1}（同镜首帧）为构图、机位轴线、透视与背景布局底图做局部演进，不要重绘背景或切换机位，仅调整人物姿态、表情与道具状态，生成 1 张独立的关键帧图片（${slot.label}）：`,
      );
      lines.push(slot.prompt);
    } else {
      if (slotContinuity) {
        lines.push(buildShotContinuityInstruction(slotContinuity));
        lines.push("");
      }
      if (refineNote) {
        lines.push(`【特别微调要求】${refineNote}`);
        lines.push("");
      }
      lines.push(`请生成 1 张独立的关键帧图片（${slot.label}），严格遵循以下画面描述：`);
      lines.push(slot.prompt);
    }
    return lines.join("\n").trim();
  }

  // Multi-frame small-batch mode
  lines.push(
    isFollowupLock
      ? `请严格以图${firstFrameRefIdx + 1}（同镜首帧）为构图、机位轴线、透视与背景布局底图做局部演进，不要重绘背景或切换机位，仅调整人物姿态、表情与道具状态，按以下顺序逐张生成共 ${slots.length} 张独立关键帧图片（不要拼图、不要漏帧）：`
      : `请严格按以下顺序逐张生成共 ${slots.length} 张独立关键帧图片（每张单独出图，不要拼图、不要漏帧、不要自行续写额外剧情）：`,
  );
  if (refineNote) {
    lines.push(`【本批统一微调要求】${refineNote}`);
  }
  lines.push("");
  slots.forEach((slot, idx) => {
    const slotContinuity = continuityBySlotKey?.get(slot.key);
    lines.push(`第 ${idx + 1} 张（${slot.label}）：`);
    if (slotContinuity) {
      lines.push(
        buildShotContinuityInstruction(slotContinuity, {
          hasFirstFrameRef: isFollowupLock,
        }),
      );
    }
    lines.push(slot.prompt || "（无提示词）");
    lines.push("");
  });

  return lines.join("\n").trim();
}

/**
 * Selects the newest generated images from a Gemini scan:
 * 1. If a pre-injection baseline snapshot is available and new images appeared, returns only the new ones.
 * 2. Otherwise returns images from the latest model response turn (`turnIndex`).
 * 3. Fallback: returns the trailing `expectedCount` images.
 */
export function selectLatestGeneratedImages(params: {
  scan: ScanResult;
  baselineKeys?: ReadonlySet<string> | null;
  expectedCount?: number;
}): {
  images: ExtractedImage[];
  source: "diff" | "latest_turn" | "tail" | "empty";
} {
  const { scan, baselineKeys, expectedCount = 1 } = params;
  if (scan.images.length === 0) {
    return { images: [], source: "empty" };
  }

  if (baselineKeys && baselineKeys.size > 0) {
    const newlyAdded = scan.images.filter((img) => {
      const key = canonicalImageKey(img.originalUrl);
      return key && !baselineKeys.has(key);
    });
    if (newlyAdded.length > 0) {
      return { images: newlyAdded, source: "diff" };
    }
  }

  let maxTurn = 0;
  for (const img of scan.images) {
    if (typeof img.turnIndex === "number" && img.turnIndex > maxTurn) {
      maxTurn = img.turnIndex;
    }
  }
  if (maxTurn > 0) {
    const latestTurnImages = scan.images.filter((img) => img.turnIndex === maxTurn);
    if (latestTurnImages.length > 0) {
      return { images: latestTurnImages, source: "latest_turn" };
    }
  }

  const count = Math.max(1, Math.min(expectedCount, scan.images.length));
  return {
    images: scan.images.slice(-count),
    source: "tail",
  };
}
