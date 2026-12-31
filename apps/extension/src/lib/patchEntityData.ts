import {
  buildCharacterProfileText,
  describeAspectRatio,
  GEMINI_GENERATED_REAL_LEAD,
  GEMINI_PROMPT_LEAD,
  NO_TEXT_PROMPT_RULE,
  resolveCharacterAvatarPrompt,
  resolveCharacterPortraitPrompts,
  resolveCharacterRealPhotoPrompts,
} from "@storyloom/shared";
import { resolveApiAssetUrl } from "./patchData.ts";
import type {
  EpisodeKeyframeSlot,
  ReferenceImageCandidate,
  StoryloomCharacter,
  StoryloomCharacterImage,
  StoryloomProject,
  StoryloomProjectAsset,
} from "./types.ts";

const ASSET_KIND_LABELS: Record<string, string> = {
  scene: "场景",
  prop: "道具",
  element: "元素",
};

function stripLabelPrefix(label: string, prefix: string): string {
  return label.startsWith(prefix) ? label.slice(prefix.length).trim() : label.trim();
}

function ensureNoTextRule(prompt: string): string {
  const trimmed = prompt.trim();
  if (!trimmed) return "";
  if (trimmed.includes("不要出现任何文字") || trimmed.includes("无文字")) {
    return trimmed;
  }
  return `${trimmed}${/[。！？.!?]$/.test(trimmed) ? "" : "。"}${NO_TEXT_PROMPT_RULE}`;
}

/**
 * Extracts ordered patch/feed slots for all project assets (scenes / props / elements).
 */
export function extractProjectAssetPatchSlots(params: {
  projectAssets: readonly StoryloomProjectAsset[];
  apiUrl: string;
}): EpisodeKeyframeSlot[] {
  const { projectAssets, apiUrl } = params;
  return projectAssets.map((asset, idx) => {
    const kindLabel = ASSET_KIND_LABELS[asset.kind] ?? "素材";
    const images = asset.images ?? [];
    const chosen = images.find((img) => img.isDefault) ?? images[0];
    const assetUrl = chosen
      ? resolveApiAssetUrl(apiUrl, chosen.assetUrl, undefined)
      : undefined;
    const rawPrompt = asset.imagePrompt?.trim() ?? "";
    const fallbackPrompt = [
      `${kindLabel}：${asset.name}`,
      asset.description?.trim() ? `设定描述：${asset.description.trim()}` : "",
    ]
      .filter(Boolean)
      .join("，");
    const key = `pas:${asset.id}`;
    return {
      slotKind: "project_asset",
      key,
      shotGroupKey: key,
      order: idx + 1,
      label: `[${kindLabel}] ${asset.name}`,
      projectAssetId: asset.id,
      assetKind: asset.kind,
      assetDescription: asset.description?.trim() || undefined,
      hasImage: Boolean(assetUrl),
      prompt: rawPrompt || fallbackPrompt,
      assetUrl,
      characterIds: [],
      projectAssetIds: [asset.id],
    };
  });
}

/**
 * Resolves reference image candidates for project asset patching.
 * Offers the current default image for single-slot local micro-edits.
 */
export function resolveProjectAssetRefCandidates(params: {
  targetSlots: readonly EpisodeKeyframeSlot[];
}): ReferenceImageCandidate[] {
  const { targetSlots } = params;
  if (targetSlots.length !== 1) return [];
  const slot = targetSlots[0];
  if (!slot?.assetUrl) return [];
  return [
    {
      id: `current:${slot.key}`,
      kind: "current_image",
      label: "当前旧图",
      sublabel: "局部微调改图",
      assetUrl: slot.assetUrl,
      defaultSelected: false,
    },
  ];
}

/**
 * Builds the Gemini prompt for one or more project assets, automatically wrapping
 * project style prefix/suffix, aspect ratio, and no-text rules.
 */
export function buildProjectAssetPatchPrompt(params: {
  slots: readonly EpisodeKeyframeSlot[];
  selectedRefs: readonly ReferenceImageCandidate[];
  project?: StoryloomProject | null;
  refineNote?: string;
}): string {
  const { slots, selectedRefs, project } = params;
  const refineNote = (params.refineNote ?? "").trim();
  if (slots.length === 0) return "";

  const lines: string[] = [];
  const styleParts = [
    project?.stylePrefix?.trim(),
    project?.styleSuffix?.trim(),
  ].filter((v): v is string => Boolean(v));
  const ar = describeAspectRatio(
    project?.defaults?.width,
    project?.defaults?.height,
  );
  const hasCurrentImage = selectedRefs.some((r) => r.kind === "current_image");

  if (selectedRefs.length > 0) {
    lines.push("【附件参考图说明】");
    selectedRefs.forEach((ref, idx) => {
      lines.push(`- 图${idx + 1}：${ref.label}（待局部修改的原图）`);
    });
    lines.push("");
  }

  if (styleParts.length > 0) {
    lines.push(`【项目统一画风】${styleParts.join("，")}`);
  }
  lines.push(
    `【画幅与规范】${ar.promptLabel}满画幅无边框独立概念参考图。${NO_TEXT_PROMPT_RULE}`,
  );
  lines.push("");

  if (slots.length === 1) {
    const slot = slots[0]!;
    if (hasCurrentImage && refineNote) {
      lines.push(
        `请基于附件中的「当前旧图」进行局部微调，不要大改构图与画风，重点修改：${refineNote}`,
      );
      if (slot.prompt) {
        lines.push("");
        lines.push(`原素材参考描述（${slot.label}）：`);
        lines.push(ensureNoTextRule(slot.prompt));
      }
    } else if (hasCurrentImage) {
      lines.push(
        `请参考附件中的「当前旧图」，优化画面细节使其严格符合以下素材设定（${slot.label}）：`,
      );
      lines.push(ensureNoTextRule(slot.prompt));
    } else {
      if (refineNote) {
        lines.push(`【特别微调要求】${refineNote}`);
        lines.push("");
      }
      lines.push(
        `请生成 1 张独立的项目视觉设定图（${slot.label}），严格遵循以下描述：`,
      );
      lines.push(ensureNoTextRule(slot.prompt));
    }
    return lines.join("\n").trim();
  }

  lines.push(
    `请严格按以下顺序逐张生成共 ${slots.length} 张独立的项目视觉设定图（每张单独出图，不要拼图、不要漏项）：`,
  );
  if (refineNote) {
    lines.push(`【本批统一微调要求】${refineNote}`);
  }
  lines.push("");
  slots.forEach((slot, idx) => {
    lines.push(`第 ${idx + 1} 张（${slot.label}）：`);
    lines.push(ensureNoTextRule(slot.prompt || slot.label));
    lines.push("");
  });

  return lines.join("\n").trim();
}

function matchCharacterImagesToSlots(
  images: readonly StoryloomCharacterImage[],
  slotLabels: readonly string[],
): Array<StoryloomCharacterImage | undefined> {
  const used = new Set<string>();
  const matched: Array<StoryloomCharacterImage | undefined> = slotLabels.map(() => undefined);

  // First pass: exact label match (normalized)
  slotLabels.forEach((label, idx) => {
    const normalized = label.trim().toLowerCase();
    if (!normalized) return;
    const hit = images.find(
      (img) => !used.has(img.id) && (img.label?.trim().toLowerCase() ?? "") === normalized,
    );
    if (hit) {
      used.add(hit.id);
      matched[idx] = hit;
    }
  });

  // Second pass: remaining images in order
  const remaining = images.filter((img) => !used.has(img.id));
  let cursor = 0;
  for (let i = 0; i < matched.length; i += 1) {
    if (!matched[i] && cursor < remaining.length) {
      matched[i] = remaining[cursor]!;
      cursor += 1;
    }
  }

  return matched;
}

/**
 * Extracts ordered patch/feed slots for a character:
 * real photos (1..3) -> avatar (1) -> portraits (1..N).
 */
export function extractCharacterPatchSlots(params: {
  character: StoryloomCharacter | null;
  apiUrl: string;
}): EpisodeKeyframeSlot[] {
  const { character, apiUrl } = params;
  if (!character) return [];

  const images = character.images ?? [];
  const realImages = images.filter((i) => i.kind === "real");
  const avatarImage = images.find((i) => i.kind === "avatar");
  const portraitImages = images.filter(
    (i) => i.kind === "portrait" || i.kind === "outfit",
  );

  const realPrompts = resolveCharacterRealPhotoPrompts({
    geminiPrompts: character.geminiPrompts ?? null,
  });
  const avatarPrompt = resolveCharacterAvatarPrompt({
    geminiPrompts: character.geminiPrompts ?? null,
  });
  const portraitPrompts = resolveCharacterPortraitPrompts({
    geminiPrompts: character.geminiPrompts ?? null,
  });

  const realSlotLabels = realPrompts.map((item) =>
    stripLabelPrefix(item.label, "真实照片 · ") || item.label || "真实照片",
  );
  const matchedReals = matchCharacterImagesToSlots(realImages, realSlotLabels);

  const portraitSlotLabels = portraitPrompts.map((item) =>
    stripLabelPrefix(item.label, "定妆照 · ") || item.label || "人物定妆照",
  );
  const matchedPortraits = matchCharacterImagesToSlots(
    portraitImages,
    portraitSlotLabels,
  );

  const slots: EpisodeKeyframeSlot[] = [];
  let order = 1;

  realPrompts.forEach((item, idx) => {
    const img = matchedReals[idx];
    const assetUrl = img
      ? resolveApiAssetUrl(apiUrl, img.assetUrl, img.assetId)
      : undefined;
    const slotLabel = realSlotLabels[idx]!;
    const key = `char:${character.id}:${item.key}`;
    slots.push({
      slotKind: "character",
      key,
      shotGroupKey: key,
      order: order++,
      label: `真实照 · ${slotLabel}`,
      hasImage: Boolean(assetUrl),
      prompt: item.prompt,
      assetUrl,
      characterIds: [character.id],
      projectAssetIds: [],
      characterId: character.id,
      characterImageKind: "real",
      characterImageId: img?.id,
      characterSlotLabel: slotLabel,
      characterSlotOrder: idx,
    });
  });

  const avatarUrl = avatarImage
    ? resolveApiAssetUrl(apiUrl, avatarImage.assetUrl, avatarImage.assetId)
    : undefined;
  const avatarKey = `char:${character.id}:avatar`;
  slots.push({
    slotKind: "character",
    key: avatarKey,
    shotGroupKey: avatarKey,
    order: order++,
    label: "Q 版头像",
    hasImage: Boolean(avatarUrl),
    prompt: avatarPrompt,
    assetUrl: avatarUrl,
    characterIds: [character.id],
    projectAssetIds: [],
    characterId: character.id,
    characterImageKind: "avatar",
    characterImageId: avatarImage?.id,
    characterSlotLabel: "Q 版头像",
    characterSlotOrder: 0,
  });

  portraitPrompts.forEach((item, idx) => {
    const img = matchedPortraits[idx];
    const assetUrl = img
      ? resolveApiAssetUrl(apiUrl, img.assetUrl, img.assetId)
      : undefined;
    const slotLabel = portraitSlotLabels[idx]!;
    const key = `char:${character.id}:${item.key}`;
    slots.push({
      slotKind: "character",
      key,
      shotGroupKey: key,
      order: order++,
      label: `定妆照 · ${slotLabel}`,
      hasImage: Boolean(assetUrl),
      prompt: item.prompt,
      assetUrl,
      characterIds: [character.id],
      projectAssetIds: [],
      characterId: character.id,
      characterImageKind: "portrait",
      characterImageId: img?.id,
      characterSlotLabel: slotLabel,
      characterSlotOrder: idx,
    });
  });

  return slots;
}

/**
 * Resolves reference image candidates for character slot generation.
 * - Existing real photos (or a freshly generated front real photo during auto-loop)
 *   are attached by default for non-first real photos, avatar, and portrait slots
 *   so Gemini locks the character's face & identity.
 * - Single-slot with an existing image also offers "当前旧图" for local micro-edits.
 */
export function resolveCharacterRefCandidates(params: {
  targetSlots: readonly EpisodeKeyframeSlot[];
  character: StoryloomCharacter | null;
  apiUrl: string;
  freshRealPhotoUrl?: string;
}): ReferenceImageCandidate[] {
  const { targetSlots, character, apiUrl, freshRealPhotoUrl } = params;
  if (!character || targetSlots.length === 0) return [];

  const candidates: ReferenceImageCandidate[] = [];
  const isOnlyFirstRealPhoto =
    targetSlots.length === 1 &&
    targetSlots[0]!.characterImageKind === "real" &&
    (targetSlots[0]!.characterSlotOrder ?? 0) === 0;

  const targetImageIds = new Set(
    targetSlots
      .map((s) => s.characterImageId)
      .filter((id): id is string => Boolean(id)),
  );

  const realImages = (character.images ?? []).filter((img) => img.kind === "real");
  const seenUrls = new Set<string>();

  for (let i = 0; i < realImages.length; i += 1) {
    const img = realImages[i]!;
    if (targetImageIds.has(img.id) && targetSlots.length === 1) {
      // Avoid attaching the exact image being replaced as a "real ref"; it will appear as "当前旧图".
      continue;
    }
    const url = resolveApiAssetUrl(apiUrl, img.assetUrl, img.assetId);
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);
    candidates.push({
      id: `char_real:${character.id}:${img.id}`,
      kind: "character",
      label: `真实照 · ${img.label?.trim() || `#${i + 1}`}`,
      sublabel: "锁脸参考图",
      assetUrl: url,
      defaultSelected: !isOnlyFirstRealPhoto,
      characterId: character.id,
      isSecondary: false,
    });
  }

  if (freshRealPhotoUrl && !seenUrls.has(freshRealPhotoUrl)) {
    seenUrls.add(freshRealPhotoUrl);
    candidates.unshift({
      id: `char_real:${character.id}:fresh_front`,
      kind: "character",
      label: "刚生成·正面真实照",
      sublabel: "锁脸主参考图",
      assetUrl: freshRealPhotoUrl,
      defaultSelected: !isOnlyFirstRealPhoto,
      characterId: character.id,
      isSecondary: false,
    });
  }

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

function adaptCharacterSlotPrompt(prompt: string, hasRealPhotoAttachment: boolean): string {
  const trimmed = prompt.trim();
  if (!hasRealPhotoAttachment && trimmed.startsWith(GEMINI_PROMPT_LEAD)) {
    return `${GEMINI_GENERATED_REAL_LEAD}${trimmed.slice(GEMINI_PROMPT_LEAD.length)}`;
  }
  return trimmed;
}

/**
 * Builds the Gemini prompt for one or more character slots (real photos, avatar, portraits),
 * always including character profile info and annotating attached real photos / current image.
 */
export function buildCharacterPatchPrompt(params: {
  slots: readonly EpisodeKeyframeSlot[];
  selectedRefs: readonly ReferenceImageCandidate[];
  character: StoryloomCharacter | null;
  refineNote?: string;
}): string {
  const { slots, selectedRefs, character } = params;
  const refineNote = (params.refineNote ?? "").trim();
  if (slots.length === 0) return "";

  const lines: string[] = [];
  const profile = character
    ? buildCharacterProfileText({
        name: character.name,
        summary: character.summary ?? "",
        description: character.description ?? "",
      })
    : "";

  if (profile) {
    lines.push("【角色基本信息】");
    lines.push(profile);
    lines.push("");
  }

  const hasCurrentImage = selectedRefs.some((r) => r.kind === "current_image");
  const hasRealAttachment = selectedRefs.some((r) => r.kind === "character");

  if (selectedRefs.length > 0) {
    lines.push("【附件参考图说明】");
    selectedRefs.forEach((ref, idx) => {
      const desc =
        ref.kind === "character"
          ? `${ref.label}（严格锁定人物脸型、五官、发型、发色与身份特征）`
          : `${ref.label}（待局部修改的原图）`;
      lines.push(`- 图${idx + 1}：${desc}`);
    });
    lines.push("");
  }

  if (slots.length === 1) {
    const slot = slots[0]!;
    const adaptedPrompt = ensureNoTextRule(
      adaptCharacterSlotPrompt(slot.prompt, hasRealAttachment),
    );
    if (hasCurrentImage && refineNote) {
      lines.push(
        `请基于附件中的「当前旧图」进行局部微调，保持人物五官与身份特征一致，重点修改：${refineNote}`,
      );
      if (adaptedPrompt) {
        lines.push("");
        lines.push(`原槽位要求（${slot.label}）：`);
        lines.push(adaptedPrompt);
      }
    } else if (hasCurrentImage) {
      lines.push(
        `请参考附件中的「当前旧图」与真实照参考图，修正画面细节使其严格符合以下要求（${slot.label}）：`,
      );
      lines.push(adaptedPrompt);
    } else {
      if (refineNote) {
        lines.push(`【特别微调要求】${refineNote}`);
        lines.push("");
      }
      lines.push(`请生成 1 张独立的角色图片（${slot.label}），严格遵循以下描述：`);
      lines.push(adaptedPrompt);
    }
    return lines.join("\n").trim();
  }

  lines.push(
    `请严格按以下顺序逐张生成共 ${slots.length} 张独立角色图片（每张单独出图，不要拼图、不要漏项，保持角色五官与身份特征高度一致；${NO_TEXT_PROMPT_RULE}）：`,
  );
  if (refineNote) {
    lines.push(`【本批统一微调要求】${refineNote}`);
  }
  lines.push("");
  slots.forEach((slot, idx) => {
    const adaptedPrompt = ensureNoTextRule(
      adaptCharacterSlotPrompt(slot.prompt, hasRealAttachment),
    );
    lines.push(`第 ${idx + 1} 张（${slot.label}）：`);
    lines.push(adaptedPrompt);
    lines.push("");
  });

  return lines.join("\n").trim();
}
