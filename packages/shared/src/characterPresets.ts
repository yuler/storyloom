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
    text: "Live2D 角色设定稿：一张图里包含全身 Q 版三视图（正面、侧面、背面）、2-3 个头部表情特写，以及关键配饰 / 个人特征标注；偏 Q 版、可爱精致的二次元画风，线条干净，细节丰富。",
  },
  {
    id: "blindbox",
    label: "3D 盲盒 Q 版",
    text: "3D 盲盒手办风格：头身比约 1:2，圆润可爱，柔和的材质与光影；展示正面、侧面、背面全身视图和 2 个表情特写。",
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

/** 直接复制到 Gemini 使用的 prompt 开头：配合一键复制的真实照片与人物简介。 */
export const GEMINI_PROMPT_LEAD =
  "参考我附上的真实照片和下方的人物简介，";

/** 头像 prompt 框的默认内容，无需 AI 即可复制到 Gemini。 */
export const DEFAULT_AVATAR_PROMPT = `${GEMINI_PROMPT_LEAD}生成该角色的 1:1 Q 版头像：保持五官与发型特征，圆脸萌系，大眼睛，暖色柔光，奶油色渐变背景。`;

/** Q 版头像的风格补充预设，「随机」按钮从中抽取。 */
export const AVATAR_STYLE_PRESETS: readonly string[] = [
  "圆脸萌系，大眼睛，暖色柔光，奶油色渐变背景",
  "日系赛璐璐风格，清晰线稿，明快配色，淡粉色背景",
  "3D 盲盒手办质感，圆润可爱，柔和光影，浅蓝纯色背景",
  "国漫搞笑 Q 版，表情夸张，粗细均匀的线条，浅黄色背景",
  "Live2D 精致二次元，发丝细节丰富，通透高光，薄荷绿渐变背景",
  "水彩晕染质感，柔和笔触，淡雅配色，米白色背景",
  "像素复古风 Q 版头像，高饱和配色，简洁纯色背景",
  "治愈系软萌风格，腮红明显，微笑表情，暖橘色柔光背景",
];

/** 服装图的风格补充预设，「随机」按钮从中抽取。 */
export const OUTFIT_STYLE_PRESETS: readonly string[] = [
  "Live2D 精致二次元换装设定图，正面与 3/4 背面全身视图，附衣领、袖口与配饰细节拆解，明亮浅灰背景",
  "日系赛璐璐清晰线稿，平涂明快配色，全身正反面穿搭展示，附鞋履与小物件特写标注",
  "3D 盲盒 Q 版手办质感，柔和棚拍柔光，突出布料材质与立体层次，干净浅色工作室背景",
  "国漫搞笑 Q 版风格，粗细均匀线稿，活力动感站姿，附服装配色卡与标志性配饰拆解",
  "暖调生活感插画风，柔和自然光影，展示完整穿搭层次与褶皱细节，米白色简洁背景",
  "时尚穿搭手账风，干净线稿与轻水彩质感，全身主图配单品拆解与材质细节标注",
];

/** 头像「随机」按钮抽取的完整 prompt（带真实照片 / 简介引导语）。 */
export const AVATAR_RANDOM_PROMPTS: readonly string[] =
  AVATAR_STYLE_PRESETS.map(
    (style) => `${GEMINI_PROMPT_LEAD}生成该角色的 1:1 Q 版头像：保持五官与发型特征，${style}。`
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
