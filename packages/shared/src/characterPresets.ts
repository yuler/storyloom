import type { Character, CharacterPromptItem } from "./schemas";

/** 人物定妆照的版式 / 画风预设。text 选中后可编辑，作为生成 prompt 的版式要求。 */
export interface PortraitPreset {
  id: string;
  label: string;
  text: string;
}

export const PORTRAIT_PRESETS: readonly PortraitPreset[] = [
  {
    id: "live2d",
    label: "Live2D 设定稿",
    text: "Live2D 角色设定稿：一张图里包含全身 Q 版三视图（正面、侧面、背面）和 2-3 个头部表情特写，清晰展现关键配饰与个人特征；偏 Q 版、可爱精致的二次元画风，线条干净，细节丰富。",
  },
  {
    id: "watercolor",
    label: "水彩插画风",
    text: "水彩插画风格：柔和的笔触与晕染质感，淡雅温暖的配色；展示正面、侧面、背面全身视图和 2 个表情特写。",
  },
  {
    id: "cel",
    label: "日系赛璐璐",
    text: "日系二次元赛璐璐风格：清晰的线稿与平涂阴影，色彩明快；展示全身三视图（正、侧、背）和表情特写。",
  },
  {
    id: "guoman",
    label: "国漫搞笑 Q 版",
    text: "2D 国漫搞笑 Q 版动画风格：大头小身，表情夸张，线条粗细均匀；展示全身正、侧、背视图和 3 个夸张表情特写。",
  },
  { id: "custom", label: "自定义", text: "" },
];

/** 统一附在角色图 prompt 末尾的无文字硬约束，防止生成文字标注/色卡/水印被视频模型带入画面。 */
export const NO_TEXT_PROMPT_RULE =
  "画面中不要出现任何文字、标签、箭头、色卡、水印或边框。";

/** 直接复制到 Gemini 使用的 prompt 开头：配合一键复制的真实照片与人物简介。 */
export const GEMINI_PROMPT_LEAD =
  "参考我附上的真实照片和下方的人物简介，";

/** 头像 prompt 框的默认内容，无需 AI 即可复制到 Gemini。 */
export const DEFAULT_AVATAR_PROMPT = `${GEMINI_PROMPT_LEAD}生成该角色的 1:1 Q 版头像：保持五官与发型特征，圆脸萌系，大眼睛，暖色柔光，奶油色渐变背景。${NO_TEXT_PROMPT_RULE}`;

/** Q 版头像的风格补充预设，「随机」按钮从中抽取。 */
export const AVATAR_STYLE_PRESETS: readonly string[] = [
  "圆脸萌系，大眼睛，暖色柔光，奶油色渐变背景",
  "日系赛璐璐风格，清晰线稿，明快配色，淡粉色背景",
  "厚涂插画风格，细腻光影与质感，柔和渐变，浅蓝纯色背景",
  "国漫搞笑 Q 版，表情夸张，粗细均匀的线条，浅黄色背景",
  "Live2D 精致二次元，发丝细节丰富，通透高光，薄荷绿渐变背景",
  "水彩晕染质感，柔和笔触，淡雅配色，米白色背景",
  "像素复古风 Q 版头像，高饱和配色，简洁纯色背景",
  "治愈系软萌风格，腮红明显，微笑表情，暖橘色柔光背景",
];

/** 服装图的风格补充预设，「随机」按钮从中抽取。 */
export const OUTFIT_STYLE_PRESETS: readonly string[] = [
  "Live2D 精致二次元换装设定图，正面与 3/4 背面全身视图，清晰呈现衣领、袖口与配饰细节，明亮浅灰背景",
  "日系赛璐璐清晰线稿，平涂明快配色，全身正反面穿搭展示，清晰呈现鞋履与随身小物件造型",
  "水彩插画风，柔和笔触与晕染质感，突出布料层次与色彩搭配，干净浅色背景",
  "国漫搞笑 Q 版风格，粗细均匀线稿，活力动感站姿，清晰展现服装色彩搭配与标志性配饰",
  "暖调生活感插画风，柔和自然光影，展示完整穿搭层次与褶皱细节，米白色简洁背景",
  "日系轻时尚插画风，干净线稿与轻水彩质感，全身正面穿搭展示，清晰呈现衣物质感与材质细节",
];

/** 头像「随机」按钮抽取的完整 prompt（带真实照片 / 简介引导语）。 */
export const AVATAR_RANDOM_PROMPTS: readonly string[] =
  AVATAR_STYLE_PRESETS.map(
    (style) =>
      `${GEMINI_PROMPT_LEAD}生成该角色的 1:1 Q 版头像：保持五官与发型特征，${style}。${NO_TEXT_PROMPT_RULE}`
  );

/** 新增服装时的场景预设，选中后填入服装名称和穿搭描述。 */
export interface OutfitPreset {
  id: string;
  name: string;
  description: string;
}

export const OUTFIT_PRESETS: readonly OutfitPreset[] = [
  {
    id: "casual",
    name: "日常休闲",
    description: "宽松纯色卫衣或 T 恤，直筒牛仔裤，白色运动鞋，简约双肩包",
  },
  {
    id: "formal",
    name: "正装 / 西装",
    description: "深色修身西装外套，白衬衫，领带，西裤，黑色皮鞋",
  },
  {
    id: "sport",
    name: "运动",
    description: "速干运动 T 恤，运动长裤或短裤，慢跑鞋，运动手环",
  },
  {
    id: "winter",
    name: "冬装",
    description: "厚实羽绒服，针织围巾和毛线帽，保暖手套，加绒长裤，短靴",
  },
  {
    id: "home",
    name: "居家睡衣",
    description: "宽松棉质睡衣套装，毛绒拖鞋，居家舒适感",
  },
  {
    id: "summer",
    name: "夏装",
    description: "短袖衬衫或印花 T 恤，短裤，帆布鞋，棒球帽或墨镜",
  },
  { id: "custom", name: "", description: "" },
];

/** 定妆照完整 Prompt 预设（带引导语，可直接复制到 Gemini）。 */
export const PORTRAIT_PROMPT_PRESETS: readonly PortraitPreset[] =
  PORTRAIT_PRESETS.filter((p) => p.text).map((p) => ({
    ...p,
    text: `${GEMINI_PROMPT_LEAD}生成该角色的定妆照。${p.text}${NO_TEXT_PROMPT_RULE}`,
  }));

/** 服装照完整 Prompt 预设（融合穿搭场景 + 画风，可直接复制到 Gemini）。 */
export const OUTFIT_PROMPT_PRESETS: readonly PortraitPreset[] = OUTFIT_PRESETS.filter(
  (p) => p.description
).map((preset, idx) => ({
  id: preset.id,
  label: preset.name,
  text: `${GEMINI_PROMPT_LEAD}生成该角色穿着「${preset.name}」的全身换装设定图：${preset.description}。${OUTFIT_STYLE_PRESETS[idx % OUTFIT_STYLE_PRESETS.length]}。${NO_TEXT_PROMPT_RULE}`,
}));

export const DEFAULT_PORTRAIT_PROMPT_COUNT = 2;
export const DEFAULT_OUTFIT_PROMPT_COUNT = 3;

/** 默认 2 个定妆照 Prompt。 */
export const DEFAULT_PORTRAIT_PROMPTS: readonly CharacterPromptItem[] =
  PORTRAIT_PROMPT_PRESETS.slice(0, DEFAULT_PORTRAIT_PROMPT_COUNT).map(
    (preset, idx) => ({
      key: `portrait_${idx + 1}`,
      label: `定妆照 ${idx + 1} · ${preset.label}`,
      kind: "portrait",
      prompt: preset.text,
    })
  );

/** 默认 3 个服装照 Prompt（3 种不同穿搭风格）。 */
export const DEFAULT_OUTFIT_PROMPTS: readonly CharacterPromptItem[] =
  OUTFIT_PROMPT_PRESETS.slice(0, DEFAULT_OUTFIT_PROMPT_COUNT).map(
    (preset, idx) => ({
      key: `outfit_${idx + 1}`,
      label: `服装 ${idx + 1} · ${preset.label}`,
      kind: "outfit",
      prompt: preset.text,
    })
  );

/** 解析角色的头像 Prompt（无保存值时回退默认）。 */
export function resolveCharacterAvatarPrompt(character: Character): string {
  const saved = character.geminiPrompts?.items.find(
    (item) => item.kind === "avatar" || item.key === "avatar"
  )?.prompt;
  return saved?.trim() || DEFAULT_AVATAR_PROMPT;
}

/** 解析角色的定妆照 Prompt 列表（至少返回默认 2 个）。 */
export function resolveCharacterPortraitPrompts(
  character: Character
): CharacterPromptItem[] {
  const saved = (character.geminiPrompts?.items ?? []).filter(
    (item) =>
      item.kind === "portrait" ||
      item.key === "portrait" ||
      item.key === "character_sheet"
  );
  if (saved.length > 0) {
    if (saved.length === 1 && saved[0].key === "portrait") {
      // 兼容旧版单条定妆照数据：保留第 1 条，补足第 2 条默认风格
      const second =
        DEFAULT_PORTRAIT_PROMPTS.find((d) => d.prompt !== saved[0].prompt) ??
        DEFAULT_PORTRAIT_PROMPTS[1];
      return [
        { ...saved[0], key: "portrait_1", label: "定妆照 1", kind: "portrait" },
        { ...second },
      ];
    }
    return saved;
  }
  return DEFAULT_PORTRAIT_PROMPTS.map((item) => ({ ...item }));
}

/** 解析角色的服装 Prompt 列表（无保存值时回退默认 3 个风格）。 */
export function resolveCharacterOutfitPrompts(
  character: Character
): CharacterPromptItem[] {
  const saved = (character.geminiPrompts?.items ?? []).filter(
    (item) => item.kind === "outfit"
  );
  if (saved.length > 0) return saved;
  return DEFAULT_OUTFIT_PROMPTS.map((item) => ({ ...item }));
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

/** 一键打包角色基本信息 + 所有 Prompt（1 头像 + N 定妆照 + M 服装照），方便直接粘贴到 Gemini。 */
export function buildAllCharacterPromptsText(character: Character): string {
  const profile = buildCharacterProfileText(character);
  const avatarPrompt = resolveCharacterAvatarPrompt(character);
  const portraitPrompts = resolveCharacterPortraitPrompts(character);
  const outfitPrompts = resolveCharacterOutfitPrompts(character);

  const sections: string[] = [];
  let index = 1;

  sections.push(`${index++}. 【Q 版头像】\n${avatarPrompt}`);

  portraitPrompts.forEach((item, idx) => {
    const text = item.prompt.trim();
    if (!text) return;
    sections.push(`${index++}. 【人物定妆照 ${idx + 1}】\n${text}`);
  });

  outfitPrompts.forEach((item, idx) => {
    const text = item.prompt.trim();
    if (!text) return;
    sections.push(`${index++}. 【服装照片 ${idx + 1}】\n${text}`);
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
