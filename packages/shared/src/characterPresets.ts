import type { Character, CharacterPromptItem } from "./schemas";

/** 人物定妆照的画风预设，勾选后拼成完整 Prompt。 */
export interface PortraitPreset {
  id: string;
  label: string;
  text: string;
}

/** 真实照片的视角/构图预设（用于纯 AI 角色先生成真实参考照）。 */
export interface RealPhotoPreset {
  id: string;
  label: string;
  text: string;
}

/** 4 个默认风格按「真人 / 2D 正常比例 / Q 版 / 3D」拉开差异，避免风格互相撞车。
 * 文案针对 Gemini Nano Banana Pro（Gemini 3 Pro Image）优化：自然语言叙述 + 关键英文术语。
 */
export const LIVE_ACTION_VERTICAL_STYLE_PREFIX =
  "真人写实影视摄影（photorealistic live-action vertical drama），9:16 竖屏微短剧实景电影质感，85mm/50mm 镜头，真实自然皮肤纹理、毛孔与发丝细节，自然实景环境光与电影明暗层次，反棚拍感、反塑料感、反网红磨皮滤镜，绝无动漫或插画感。";

export const LIVE_ACTION_VERTICAL_STYLE_SUFFIX =
  "满画幅 9:16 竖屏实景电影静帧，无黑边，无文字水印。";

export const LIVE_ACTION_VERTICAL_DEFAULTS = {
  width: 544,
  height: 960,
  fps: 24,
  steps: 8,
} as const;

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

/** 无真实照片时（纯 AI 角色），头像与定妆照衔接前序生成的真实照片的引导语。 */
export const GEMINI_GENERATED_REAL_LEAD =
  "参考上方生成的真实照片和角色基本信息，";

/** 真实照片 Prompt 区域的备注。 */
export const REAL_PHOTO_PROMPT_NOTE =
  "已针对 Gemini Nano Banana Pro 优化，建议 3:4 竖版，最多 3 张";

/**
 * 真实照片的 3 个视角预设（对应 MAX_REAL_IMAGES = 3）：
 * 默认勾选全部 3 张（正面半身、四分之三侧面、自然全身），一次补齐多角度真实参考照。
 */
export const REAL_PHOTO_PRESETS: readonly RealPhotoPreset[] = [
  {
    id: "front",
    label: "正面半身生活照",
    text: `根据上方角色基本信息，生成该角色的真实生活照（photorealistic candid portrait），3:4 竖版正面半身构图。人物自然面向镜头，五官、年龄、性别、发型、发色、气质与日常穿搭严格契合角色设定。85mm portrait 镜头质感，真实自然皮肤纹理与发丝细节，柔和自然光，生活化的真实日常环境虚化背景，不要证件照感、不要影棚摆拍感、不要任何插画或动漫感。${NO_TEXT_PROMPT_RULE}`,
  },
  {
    id: "side",
    label: "四分之三侧面生活照",
    text: `根据上方角色基本信息，生成该角色的真实生活照（photorealistic candid portrait），3:4 竖版四分之三侧面半身构图。保持与正面照完全一致的脸型、五官、发型、发色与穿搭，人物自然微侧身，清晰展现侧脸轮廓、鼻梁下颌线条与发丝细节。50mm 镜头自然光抓拍质感，真实皮肤与衣物材质，生活化背景适度虚化，不要插画或动漫感。${NO_TEXT_PROMPT_RULE}`,
  },
  {
    id: "full",
    label: "自然全身照",
    text: `根据上方角色基本信息，生成该角色的真实全身生活照（photorealistic full-body candid photo），3:4 竖版全身构图。保持与正面照完全一致的五官、发型、气质与穿搭，人物自然站立于契合角色背景的日常场景中，清晰展现身高比例、体型姿态与完整日常服装细节。自然环境光，真实相机摄影质感，不要棚拍摆拍感、不要插画或动漫感。${NO_TEXT_PROMPT_RULE}`,
  },
];

/** 默认勾选全部 3 张真实照片。 */
export const DEFAULT_REAL_PHOTO_PRESET_IDS: readonly string[] =
  REAL_PHOTO_PRESETS.map((p) => p.id);

const realPhotoKey = (presetId: string) => `real_${presetId}`;
const REAL_PHOTO_PRESET_KEY_SET = new Set(
  REAL_PHOTO_PRESETS.map((p) => realPhotoKey(p.id))
);

/** 按勾选的真实照预设 id（保持预设顺序）构造真实照片 Prompt 列表。 */
export function buildRealPhotoPromptItems(
  presetIds: readonly string[]
): CharacterPromptItem[] {
  return REAL_PHOTO_PRESETS.filter((p) => presetIds.includes(p.id)).map(
    (preset) => ({
      key: realPhotoKey(preset.id),
      label: `真实照片 · ${preset.label}`,
      kind: "real",
      prompt: preset.text,
    })
  );
}

/** 默认真实照片 Prompt 列表（正面半身生活照）。 */
export const DEFAULT_REAL_PHOTO_PROMPTS: readonly CharacterPromptItem[] =
  buildRealPhotoPromptItems(DEFAULT_REAL_PHOTO_PRESET_IDS);

export interface ResolvedRealPhotoPrompts {
  items: CharacterPromptItem[];
  selectedPresetIds: string[];
  isCustom: boolean;
}

/**
 * 解析角色的真实照片 Prompt 状态：
 * - 若存在 CLI / Agent 写入的自定义真实照 Prompt（key 不属于内置预设），自定义优先；
 * - 否则按勾选的内置预设返回（未勾选过时默认仅选中「正面半身生活照」）。
 */
export function resolveCharacterRealPhotoState(
  character: Pick<Character, "geminiPrompts">
): ResolvedRealPhotoPrompts {
  const savedReal = (character.geminiPrompts?.items ?? []).filter(
    (item) => item.kind === "real" && item.prompt.trim().length > 0
  );
  const hasCustom = savedReal.some(
    (item) => !REAL_PHOTO_PRESET_KEY_SET.has(item.key)
  );
  if (hasCustom) {
    return {
      items: savedReal,
      selectedPresetIds: [...DEFAULT_REAL_PHOTO_PRESET_IDS],
      isCustom: true,
    };
  }

  const savedKeys = new Set(savedReal.map((item) => item.key));
  const ids = REAL_PHOTO_PRESETS.filter((p) =>
    savedKeys.has(realPhotoKey(p.id))
  ).map((p) => p.id);
  const selectedPresetIds =
    ids.length > 0 ? ids : [...DEFAULT_REAL_PHOTO_PRESET_IDS];

  return {
    items: buildRealPhotoPromptItems(selectedPresetIds),
    selectedPresetIds,
    isCustom: false,
  };
}

/** 解析角色的真实照片 Prompt 列表。 */
export function resolveCharacterRealPhotoPrompts(
  character: Pick<Character, "geminiPrompts">
): CharacterPromptItem[] {
  return resolveCharacterRealPhotoState(character).items;
}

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
export function resolveCharacterAvatarPrompt(
  character: Pick<Character, "geminiPrompts">
): string {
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

/** 解析角色的定妆照 Prompt 列表（若有自定义 CLI/AI 定妆照 Prompt 则优先保留，否则按勾选的预设返回）。 */
export function resolveCharacterPortraitPrompts(
  character: Pick<Character, "geminiPrompts">
): CharacterPromptItem[] {
  const savedPortraits = (character.geminiPrompts?.items ?? []).filter(
    (item) => item.kind === "portrait" && item.prompt.trim().length > 0
  );
  const presetKeySet = new Set(PORTRAIT_PRESETS.map((p) => portraitKey(p.id)));
  const customItems = savedPortraits.filter(
    (item) =>
      !presetKeySet.has(item.key) &&
      item.key !== "portrait_legacy" &&
      !/^portrait_\d+$/.test(item.key)
  );
  if (customItems.length > 0) {
    return customItems;
  }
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

/** 单条真实照片 Prompt 复制文本：自动附带角色基本信息，可直接贴进 Gemini。 */
export function buildSingleRealPhotoCopyText(
  character: Pick<Character, "name" | "summary" | "description">,
  prompt: string
): string {
  const profile = buildCharacterProfileText(character);
  const trimmed = prompt.trim();
  if (!profile) return trimmed;
  return ["【角色基本信息】", profile, "", trimmed].join("\n");
}

function adaptPromptForGeneratedRealPhoto(prompt: string): string {
  if (prompt.startsWith(GEMINI_PROMPT_LEAD)) {
    return `${GEMINI_GENERATED_REAL_LEAD}${prompt.slice(GEMINI_PROMPT_LEAD.length)}`;
  }
  return prompt;
}

/**
 * 一键打包角色基本信息 + 所有 Prompt，方便直接粘贴到 Gemini：
 * - 已有真实照片：1 头像 + N 定妆照（引导语参考已附上的真实照片）；
 * - 尚无真实照片（纯 AI 角色）：先附真实照片 Prompt，再接 1 头像 + N 定妆照。
 */
export function buildAllCharacterPromptsText(character: Character): string {
  const profile = buildCharacterProfileText(character);
  const hasRealPhotos = (character.images ?? []).some(
    (img) => img.kind === "real"
  );
  const realPhotoPrompts = hasRealPhotos
    ? []
    : resolveCharacterRealPhotoPrompts(character);
  const rawAvatarPrompt = resolveCharacterAvatarPrompt(character);
  const rawPortraitPrompts = resolveCharacterPortraitPrompts(character);

  const avatarPrompt = hasRealPhotos
    ? rawAvatarPrompt
    : adaptPromptForGeneratedRealPhoto(rawAvatarPrompt);

  const sections: string[] = [];
  let index = 1;

  realPhotoPrompts.forEach((item, idx) => {
    const suffix = item.label.startsWith("真实照片 · ")
      ? ` · ${item.label.slice("真实照片 · ".length)}`
      : item.label && item.label !== "真实照片"
        ? ` · ${item.label}`
        : "";
    sections.push(
      `${index++}. 【真实照片 ${idx + 1}${suffix}】\n${item.prompt}`
    );
  });

  sections.push(`${index++}. 【Q 版头像】\n${avatarPrompt}`);

  rawPortraitPrompts.forEach((item, idx) => {
    const style = item.label.replace("定妆照 · ", "");
    const prompt = hasRealPhotos
      ? item.prompt
      : adaptPromptForGeneratedRealPhoto(item.prompt);
    sections.push(`${index++}. 【人物定妆照 ${idx + 1} · ${style}】\n${prompt}`);
  });

  const leadInstruction = hasRealPhotos
    ? `请参考我附上的角色真实照片和上方角色基本信息，依次生成以下共 ${sections.length} 张图片（每条单独生成一张图，保持角色五官与身份特征高度一致；${NO_TEXT_PROMPT_RULE}）：`
    : `请根据上方角色基本信息，依次生成以下共 ${sections.length} 张图片：先生成真实照片确立该角色的长相、五官与外貌特征，再严格参考上方生成的真实照片，继续生成 Q 版头像与人物定妆照（每条单独生成一张图，保持角色五官与身份特征高度一致；${NO_TEXT_PROMPT_RULE}）：`;

  return [
    "【角色基本信息】",
    profile,
    "",
    leadInstruction,
    "",
    sections.join("\n\n"),
  ].join("\n");
}

/** 角色声音辨识度的常用预设，用于 MiniMax H3 保持跨镜头人声一致。 */
export interface VoiceProfilePreset {
  id: string;
  label: string;
  text: string;
}

export const VOICE_PROFILE_PRESETS: readonly VoiceProfilePreset[] = [
  {
    id: "young_male_office",
    label: "青年男声·清亮社畜",
    text: "27岁年轻中国男性，偏清亮高亢的青年男声，语速偏快、吐字利落，带吐槽感与无奈叹气尾音",
  },
  {
    id: "young_female_lively",
    label: "青年女声·元气活泼",
    text: "22岁年轻中国女性，清脆明亮的元气少女声线，语速轻快、语调上扬富有感染力",
  },
  {
    id: "mature_male_boss",
    label: "成熟男声·低沉浑厚",
    text: "40岁中年中国男性，低沉浑厚带磁性的中低音男声，中气十足、语速偏慢从容，习惯重音强调",
  },
  {
    id: "gentle_female",
    label: "知性女声·温柔克制",
    text: "30岁左右中国女性，温和清润的知性女声，吐字清晰平稳，语速不疾不徐、自带从容感",
  },
  {
    id: "cute_child",
    label: "可爱童声·软萌清脆",
    text: "6-8岁软萌清脆童声，音调偏高、带天真好奇的尾音起伏与轻微奶声质感",
  },
  {
    id: "ai_robot",
    label: "AI 机械音·冷静平直",
    text: "中性偏冷淡的电子AI合成音，语调平直几乎无情绪起伏，带轻微金属电子质感与清晰播音咬字",
  },
  {
    id: "narrator",
    label: "旁白解说·沉稳磁性",
    text: "专业纪录片/故事旁白声线，吐字饱满清晰、节奏稳健，带克制的叙事张力",
  },
];
