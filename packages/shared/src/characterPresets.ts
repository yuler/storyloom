import type { Character, CharacterPromptItem } from "./schemas";

/** 人物定妆照的画风预设，勾选后拼成完整 Prompt。 */
export interface PortraitPreset {
  id: string;
  label: string;
  text: string;
}

/**
 * 4 个默认风格按「真人 / 2D 正常比例 / Q 版 / 3D」拉开差异，避免风格互相撞车。
 * 文案针对 Gemini Nano Banana Pro（Gemini 3 Pro Image）优化：自然语言叙述 + 关键英文术语。
 */
export const PORTRAIT_PRESETS: readonly PortraitPreset[] = [
  {
    id: "realistic",
    label: "真人写实",
    text: "画风：真人写实摄影（photorealistic），专业影视定妆照质感，85mm portrait 镜头，真实皮肤纹理与发丝细节，自然肤色，不要任何插画或动漫感。",
  },
  {
    id: "cel",
    label: "日系赛璐璐",
    text: "画风：日系动画赛璐璐（anime cel-shading），正常 7 头身比例，干净利落的线稿，两阶平涂阴影，明快饱和的配色，高品质 TV 动画设定稿质感。",
  },
  {
    id: "chibi",
    label: "Q 版",
    text: "画风：Q 版（chibi）2–3 头身，大头小身，大眼睛，圆润简洁的线条，柔和平涂，萌系可爱，表情特写可更夸张。",
  },
  {
    id: "pixar",
    label: "3D 皮克斯",
    text: "画风：3D 动画电影风格（Pixar-style 3D render），圆润造型，略夸张的五官比例，柔和的次表面散射皮肤，电影级灯光与精致材质。",
  },
];

/** 定妆照统一版式：16:9 横版三视图 + 表情特写，方便直接作为视频模型参考图。 */
export const PORTRAIT_LAYOUT_RULE =
  "生成该角色的定妆照（character design sheet），16:9 横版。严格保持照片中人物的脸型、五官、发型、发色和标志性特征，让人一眼认出是同一个人。左侧为全身三视图（正面、侧面、背面），比例一致；右侧为 3 个头部表情特写（平静、开心、惊讶）。纯净浅灰背景，柔和均匀的影棚光，各视图服装、配色、配饰完全一致。";

/** 定妆照 Prompt 区域的备注。 */
export const PORTRAIT_PROMPT_NOTE =
  "已针对 Gemini Nano Banana Pro 优化，建议 16:9 或 3:2 画幅";

/** 统一附在角色图 prompt 末尾的无文字硬约束，防止生成文字标注/色卡/水印被视频模型带入画面。 */
export const NO_TEXT_PROMPT_RULE =
  "画面中不要出现任何文字、标签、箭头、色卡、水印或边框。";

/** 直接复制到 Gemini 使用的 prompt 开头：配合一键复制的真实照片与人物简介。 */
export const GEMINI_PROMPT_LEAD =
  "参考我附上的真实照片和下方的人物简介，";

/** 头像 prompt 框的默认内容，无需 AI 即可复制到 Gemini。 */
export const DEFAULT_AVATAR_PROMPT = `${GEMINI_PROMPT_LEAD}生成该角色的 1:1 方形 Q 版头像（chibi avatar），胸像居中构图：严格保持照片中人物的脸型、五官、发型和发色，让人一眼认出是同一个人；圆脸萌系，大眼睛，暖色柔光，奶油色渐变背景。${NO_TEXT_PROMPT_RULE}`;

/** Q 版头像的风格补充预设，「随机」按钮从中抽取。 */
export const AVATAR_STYLE_PRESETS: readonly string[] = [
  "圆脸萌系，大眼睛，暖色柔光，奶油色渐变背景",
  "日系赛璐璐风格，清晰线稿，明快配色，淡粉色背景",
  "厚涂插画风格，细腻光影与质感，柔和渐变，浅蓝纯色背景",
  "国漫搞笑 Q 版，表情夸张，粗细均匀的线条，浅黄色背景",
  "Live2D 精致二次元，发丝细节丰富，通透高光，薄荷绿渐变背景",
  "像素复古风 Q 版头像，高饱和配色，简洁纯色背景",
  "治愈系软萌风格，腮红明显，微笑表情，暖橘色柔光背景",
];

/** 头像「随机」按钮抽取的完整 prompt（带真实照片 / 简介引导语）。 */
export const AVATAR_RANDOM_PROMPTS: readonly string[] =
  AVATAR_STYLE_PRESETS.map(
    (style) =>
      `${GEMINI_PROMPT_LEAD}生成该角色的 1:1 方形 Q 版头像（chibi avatar），胸像居中构图：严格保持照片中人物的脸型、五官、发型和发色，让人一眼认出是同一个人；${style}。${NO_TEXT_PROMPT_RULE}`
  );

/** 定妆照完整 Prompt 预设（带引导语，可直接复制到 Gemini）。 */
export const PORTRAIT_PROMPT_PRESETS: readonly PortraitPreset[] =
  PORTRAIT_PRESETS.map((p) => ({
    ...p,
    text: `${GEMINI_PROMPT_LEAD}${PORTRAIT_LAYOUT_RULE}${p.text}${NO_TEXT_PROMPT_RULE}`,
  }));

const portraitKey = (presetId: string) => `portrait_${presetId}`;

/** 按勾选的风格 id（保持预设顺序）构造定妆照 Prompt 列表。 */
export function buildPortraitPromptItems(
  presetIds: readonly string[]
): CharacterPromptItem[] {
  return PORTRAIT_PROMPT_PRESETS.filter((p) => presetIds.includes(p.id)).map(
    (preset) => ({
      key: portraitKey(preset.id),
      label: `定妆照 · ${preset.label}`,
      kind: "portrait",
      prompt: preset.text,
    })
  );
}

/** 默认勾选全部 4 个风格。 */
export const DEFAULT_PORTRAIT_PROMPTS: readonly CharacterPromptItem[] =
  buildPortraitPromptItems(PORTRAIT_PRESETS.map((p) => p.id));

/** 解析角色的头像 Prompt（无保存值时回退默认）。 */
export function resolveCharacterAvatarPrompt(character: Character): string {
  const saved = character.geminiPrompts?.items.find(
    (item) => item.kind === "avatar" || item.key === "avatar"
  )?.prompt;
  return saved?.trim() || DEFAULT_AVATAR_PROMPT;
}

/** 角色当前勾选的定妆照风格 id；无有效勾选（含旧版自由文本数据）时默认全选。 */
export function resolveCharacterPortraitPresetIds(
  character: Pick<Character, "geminiPrompts">
): string[] {
  const savedKeys = new Set(
    (character.geminiPrompts?.items ?? [])
      .filter((item) => item.kind === "portrait")
      .map((item) => item.key)
  );
  const ids = PORTRAIT_PRESETS.filter((p) => savedKeys.has(portraitKey(p.id))).map(
    (p) => p.id
  );
  return ids.length > 0 ? ids : PORTRAIT_PRESETS.map((p) => p.id);
}

/** 解析角色的定妆照 Prompt 列表（始终使用最新预设文案）。 */
export function resolveCharacterPortraitPrompts(
  character: Pick<Character, "geminiPrompts">
): CharacterPromptItem[] {
  return buildPortraitPromptItems(resolveCharacterPortraitPresetIds(character));
}

const GEMINI_PLACEHOLDER_LABEL_RE = /^Gemini #\d+$/i;

/**
 * 为新上传的人物定妆照决定默认标签：
 * - 当传入的 label 为空或为浏览器插件生成的占位名（`Gemini #01`）时，
 *   按角色勾选的定妆照风格顺序取第一个尚未被现有定妆照占用的风格名；
 * - 若所有勾选风格都已占用，保留原 label（为空则回退 fallbackLabel）；
 * - 若显式传入其他自定义名称，直接保留。
 */
export function resolveUploadedPortraitLabel(options: {
  character: Pick<Character, "geminiPrompts">;
  existingPortraitLabels: readonly string[];
  incomingLabel?: string | null;
  fallbackLabel: string;
}): string {
  const trimmed = options.incomingLabel?.trim() ?? "";
  const isPlaceholder = !trimmed || GEMINI_PLACEHOLDER_LABEL_RE.test(trimmed);
  if (!isPlaceholder) {
    return trimmed;
  }

  const used = new Set(options.existingPortraitLabels.map((l) => l.trim()));
  const selectedIds = resolveCharacterPortraitPresetIds(options.character);
  for (const id of selectedIds) {
    const preset = PORTRAIT_PRESETS.find((p) => p.id === id);
    if (preset && !used.has(preset.label)) {
      return preset.label;
    }
  }

  return trimmed || options.fallbackLabel;
}

/** 构造角色基本信息文本。 */
export function buildCharacterProfileText(
  character: Pick<Character, "name" | "summary" | "description">
): string {
  return [
    `角色：${character.name}`,
    character.summary.trim() && `简介：${character.summary.trim()}`,
    character.description.trim() && `设定：${character.description.trim()}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** 一键打包角色基本信息 + 所有 Prompt（1 头像 + N 定妆照），方便直接粘贴到 Gemini。 */
export function buildAllCharacterPromptsText(character: Character): string {
  const profile = buildCharacterProfileText(character);
  const avatarPrompt = resolveCharacterAvatarPrompt(character);
  const portraitPrompts = resolveCharacterPortraitPrompts(character);

  const sections: string[] = [];
  let index = 1;

  sections.push(`${index++}. 【Q 版头像】\n${avatarPrompt}`);

  portraitPrompts.forEach((item, idx) => {
    const style = item.label.replace("定妆照 · ", "");
    sections.push(`${index++}. 【人物定妆照 ${idx + 1} · ${style}】\n${item.prompt}`);
  });

  return [
    "【角色基本信息】",
    profile,
    "",
    `请参考我附上的角色真实照片和上方角色基本信息，依次生成以下共 ${sections.length} 张图片（每条单独生成一张图，保持角色五官与身份特征高度一致；${NO_TEXT_PROMPT_RULE}）：`,
    "",
    sections.join("\n\n"),
  ].join("\n");
}
