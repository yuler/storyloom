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
