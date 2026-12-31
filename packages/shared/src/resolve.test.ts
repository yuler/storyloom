import { describe, expect, it } from "bun:test";
import {
  DEFAULT_VIDEO_PARAMS,
  JobSchema,
  formatH3SpokenDialogue,
  joinPromptParts,
  resolveShot,
} from "./index";

const I2VA_ALIGNMENT =
  "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.";
const I2VA_LAST_ALIGNMENT =
  "At the end of the target video, <Picture 2> (from [Shot 1]) is fully referenced.";
const REF2VA_ALIGNMENT =
  "Use <Picture 1> solely as the character's appearance and outfit reference; render a single continuous cinematic scene without reproducing any sheet layout, multi-view grid, color swatches, or labels from the reference.";
const CLEAN_FRAME_CUE = "Clean full-bleed picture from edge to edge.";
const DEFAULT_SOUNDSCAPE =
  "Speech consists solely of the tagged <d> lines from the listed speakers. Natural room tone and the physical sounds of the visible action continue throughout.";
const SILENT_SOUNDSCAPE =
  "Subtle natural ambient room tone and quiet realistic physical foley of the visible action.";

function officialPrompt(opts: {
  body: string;
  i2v?: boolean;
  hasLastFrame?: boolean;
  ref2va?: boolean;
  hasDialogue?: boolean;
  music?: string;
}): string {
  const inner = opts.ref2va ? `${REF2VA_ALIGNMENT} ${opts.body}` : opts.body;
  const soundscape = opts.hasDialogue ? DEFAULT_SOUNDSCAPE : SILENT_SOUNDSCAPE;
  const fields = [
    `integrated_multimodal_description: [Shot 1] ${inner} ${CLEAN_FRAME_CUE}`,
    `overall_soundscape: ${soundscape}`,
    `non_diegetic_music: ${opts.music ?? "N/A"}`,
  ].join("\n\n");
  if (!opts.i2v) return fields;
  const alignment = opts.hasLastFrame
    ? `${I2VA_ALIGNMENT} ${I2VA_LAST_ALIGNMENT}`
    : I2VA_ALIGNMENT;
  return `${alignment}\n\n${fields}`;
}

describe("joinPromptParts", () => {
  it("joins English prefix, body, and suffix with spaces", () => {
    expect(
      joinPromptParts("Cinematic lighting", "A woman walks in rain", "No BGM.")
    ).toBe("Cinematic lighting A woman walks in rain No BGM.");
  });

  it("joins Chinese punctuation cleanly without extra spaces", () => {
    expect(
      joinPromptParts("2D 国漫搞笑 Q 版动画，", "远景仰拍开场。", "无背景音乐。")
    ).toBe("2D 国漫搞笑 Q 版动画，远景仰拍开场。无背景音乐。");
  });

  it("skips empty prefix or suffix", () => {
    expect(joinPromptParts("", "  solo prompt  ", "   ")).toBe("solo prompt");
  });
});

describe("resolveShot", () => {
  it("inherits defaults from system -> project -> episode -> shot", () => {
    const project = {
      stylePrefix: "2D 国漫，",
      styleSuffix: "无背景音乐。",
      defaults: { width: 1280, height: 720, steps: 4, gpu: "A100,L4" },
    };
    const episode = {
      defaults: { height: 544, length: 90 },
    };
    const shot = {
      id: "shot_01",
      name: "Shot 01",
      prompt: "主角推开门。",
      mode: "ref2va" as const,
      seed: 5101,
      length: 73,
    };

    const resolved = resolveShot(project, episode, shot);
    expect(resolved).toEqual({
      id: "shot_01",
      name: "Shot 01",
      mode: "ref2va",
      seed: 5101,
      prompt: officialPrompt({ ref2va: true, body: "主角推开门。" }),
      width: 1280,
      height: 544,
      length: 73,
      steps: 4,
      fps: DEFAULT_VIDEO_PARAMS.fps,
      gpu: "A100,L4",
    });
  });

  it("keeps project style text only for t2v shots", () => {
    const project = { stylePrefix: "2D 国漫，", styleSuffix: "", defaults: {} };
    const base = { id: "s", name: "S", prompt: "A man opens the door.", seed: 1, length: 73 };
    const t2v = resolveShot(project, { defaults: {} }, { ...base, mode: "t2v" });
    const i2v = resolveShot(project, { defaults: {} }, { ...base, mode: "i2v" });
    expect(t2v.prompt).toContain("2D 国漫");
    expect(i2v.prompt).not.toContain("2D 国漫");
  });

  it("wraps i2v prompts in the official H3 structure and drops subtitle ban lists", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_03",
        name: "Shot 03",
        prompt:
          "角色微笑说话。无背景音乐。画面中严禁出现任何字幕、底部对白文字、弹幕或水印（no subtitles, no captions, no burned-in text, no watermark）。",
        mode: "i2v",
        seed: 7,
        length: 73,
      }
    );
    expect(resolved.prompt).toBe(
      officialPrompt({ i2v: true, body: "角色微笑说话。" })
    );
    expect(resolved.prompt).not.toMatch(/字幕|subtitle|caption|watermark|水印/i);
  });

  it("keeps spoken lines in dialogue tags, adds a speaker id, and uses N/A music", () => {
    const silent = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_04",
        name: "Shot 04",
        prompt: "原野笑着说：“恭喜！”",
        mode: "i2v",
        seed: 8,
        length: 73,
      }
    );
    expect(silent.prompt).toBe(
      officialPrompt({
        i2v: true,
        hasDialogue: true,
        body: "原野笑着说：(S1) <d>[Chinese] 恭喜！</d>",
      })
    );

    const withBgm = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_05",
        name: "Shot 05",
        prompt: "轻松的吉他配乐响起，角色走过街道。",
        mode: "i2v",
        seed: 9,
        length: 73,
      }
    );
    expect(withBgm.prompt).toBe(
      officialPrompt({
        i2v: true,
        body: "轻松的吉他配乐响起，角色走过街道。",
        music: "The background music described in the shot.",
      })
    );
  });

  it("picks mode-specific default steps (4 for ref2va, 8 for i2v/t2v) when not overridden", () => {
    const ref2va = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_ref",
        name: "Ref Shot",
        prompt: "原野微笑。",
        mode: "ref2va",
        seed: 10,
        length: 73,
      }
    );
    const i2v = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_i2v",
        name: "I2V Shot",
        prompt: "原野微笑。",
        mode: "i2v",
        seed: 11,
        length: 73,
      }
    );
    expect(ref2va.steps).toBe(4);
    expect(i2v.steps).toBe(8);
  });

  it("falls back to episode and system defaults when shot length is null", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: { length: 100 } },
      {
        id: "shot_02",
        name: "Shot 02",
        prompt: "Rainy alley",
        mode: "t2v",
        seed: 42,
        length: null,
      }
    );
    expect(resolved.length).toBe(100);
    expect(resolved.width).toBe(DEFAULT_VIDEO_PARAMS.width);
    expect(resolved.gpu).toBe(DEFAULT_VIDEO_PARAMS.gpu);
    expect(resolved.prompt).toBe(officialPrompt({ body: "Rainy alley" }));
  });

  it("sends H3 dialogue tags in the final prompt when the shot body still uses quotes", () => {
    const resolved = resolveShot(
      { stylePrefix: "2D 国漫高效风格", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_03",
        name: "镜 3：原野询问",
        prompt:
          "客厅暖光近景特写，原野大声问道：“啥？不是早就确定小棉袄了吗，咋突然变卦了？”",
        mode: "ref2va",
        seed: 3371,
        length: 96,
      }
    );
    expect(resolved.prompt).toContain(
      "<d>[Chinese] 啥？不是早就确定小棉袄了吗，咋突然变卦了？</d>"
    );
    expect(resolved.prompt).toContain("(S1)");
    expect(resolved.prompt).not.toContain("“啥？");
    expect(resolved.prompt).toContain("integrated_multimodal_description:");
    expect(resolved.prompt).not.toMatch(/字幕|subtitle|caption/i);
  });

  it("strips Chinese no-dialogue prefixes and uses silent soundscape when no <d> tag is present", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_silent",
        name: "Silent",
        prompt: "无对白，无背景音，主角挠挠头看了看表，房间里只有挂钟滴答声。",
        mode: "i2v",
        seed: 21,
        length: 124,
      }
    );
    expect(resolved.prompt).toBe(
      officialPrompt({
        i2v: true,
        hasDialogue: false,
        body: "主角挠挠头看了看表，房间里只有挂钟滴答声。",
      })
    );
  });

  it("adds last-frame alignment when hasLastFrame is true", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_fl2v",
        name: "FL2V",
        prompt: "镜头缓慢推近，主角微笑转身。",
        mode: "i2v",
        seed: 22,
        length: 124,
        hasLastFrame: true,
      }
    );
    expect(resolved.prompt).toBe(
      officialPrompt({
        i2v: true,
        hasLastFrame: true,
        body: "镜头缓慢推近，主角微笑转身。",
      })
    );
  });
});

describe("formatH3SpokenDialogue", () => {
  it("rewrites quoted spoken lines into H3 dialogue tags", () => {
    expect(
      formatH3SpokenDialogue(
        "原野从困惑转为惊讶地大声问道：“啥？不是早就确定小棉袄了吗，咋突然变卦了？”"
      )
    ).toBe(
      "原野从困惑转为惊讶地大声问道：<d>[Chinese] 啥？不是早就确定小棉袄了吗，咋突然变卦了？</d>"
    );
  });

  it("keeps short on-screen labels and already tagged dialogue", () => {
    expect(formatH3SpokenDialogue("灯箱招牌写着「口福居」。")).toBe(
      "灯箱招牌写着「口福居」。"
    );
    expect(formatH3SpokenDialogue('热搜榜刷新，红色"爆"字跳动。')).toBe(
      '热搜榜刷新，红色"爆"字跳动。'
    );
    expect(formatH3SpokenDialogue("屏幕弹出“合并成功”提示。")).toBe(
      "屏幕弹出“合并成功”提示。"
    );
    expect(formatH3SpokenDialogue("原野喊：“快跑”")).toBe(
      "原野喊：<d>[Chinese] 快跑</d>"
    );
    expect(
      formatH3SpokenDialogue(
        "原野大声问：<d>[Chinese] 啥？不是早就确定小棉袄了吗？</d>"
      )
    ).toBe("原野大声问：<d>[Chinese] 啥？不是早就确定小棉袄了吗？</d>");
  });

  it("binds multiple character references in ref2va prompts", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_multi_ref",
        name: "Multi Ref",
        prompt: "两人相视一笑。",
        mode: "ref2va",
        seed: 12,
        length: 73,
        refCount: 2,
      }
    );
    expect(resolved.prompt).toContain(
      "Use <Picture 1>, <Picture 2> solely as the characters' appearance and outfit references; render a single continuous cinematic scene without reproducing any sheet layout, multi-view grids, color swatches, or labels from the references."
    );
    expect(resolved.prompt).toContain(CLEAN_FRAME_CUE);
  });

  it("rewrites long corner-quoted spoken lines but not sign names", () => {
    expect(
      formatH3SpokenDialogue(
        "旁白中文说：「那年冬天，五个年轻人以为这只是一顿普通晚饭。」"
      )
    ).toBe(
      "旁白中文说：<d>[Chinese] 那年冬天，五个年轻人以为这只是一顿普通晚饭。</d>"
    );
  });

  it("injects speaker voice profiles into overall_soundscape and reuses speaker IDs per character", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_voice_multi",
        name: "Multi Voice",
        prompt:
          "小林激动大喊：<d>[Chinese] 你干嘛发群里！</d> 阿智冷静回应：<d>[Chinese] 已同步全员。</d> 小林崩溃：<d>[Chinese] 快撤回！</d>",
        mode: "i2v",
        seed: 7,
        length: 96,
        speakerVoices: [
          {
            name: "小林",
            voiceProfile: "27岁年轻男性，清亮高亢快语速",
            linked: true,
          },
          {
            name: "阿智",
            voiceProfile: "冷淡平直的电子AI合成音",
            linked: true,
          },
          {
            name: "王总",
            voiceProfile: "40岁低沉浑厚中年男声",
            linked: false,
          },
        ],
      }
    );

    expect(resolved.prompt).toContain("小林激动大喊：(S1) <d>[Chinese] 你干嘛发群里！</d>");
    expect(resolved.prompt).toContain("阿智冷静回应：(S2) <d>[Chinese] 已同步全员。</d>");
    expect(resolved.prompt).toContain("小林崩溃：(S1) <d>[Chinese] 快撤回！</d>");
    expect(resolved.prompt).toContain(
      "Speaker voice profiles: (S1) 小林: 27岁年轻男性，清亮高亢快语速. (S2) 阿智: 冷淡平直的电子AI合成音."
    );
    expect(resolved.prompt).not.toContain("王总");
  });

  it("falls back to single linked character voice and skips voice profiles on silent shots", () => {
    const spoken = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_single_voice",
        name: "Single Voice",
        prompt: "他无奈叹气：<d>[Chinese] 又要加班。</d>",
        mode: "i2v",
        seed: 8,
        length: 73,
        speakerVoices: [
          { name: "小林", voiceProfile: "清亮年轻男声", linked: true },
          { name: "王总", voiceProfile: "低沉中年男声", linked: false },
        ],
      }
    );
    expect(spoken.prompt).toContain("(S1) <d>[Chinese] 又要加班。</d>");
    expect(spoken.prompt).toContain("Speaker voice profiles: (S1) 小林: 清亮年轻男声.");

    const silent = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_silent_voice",
        name: "Silent Voice",
        prompt: "小林缓慢合上电脑，只有办公室空调低鸣。",
        mode: "i2v",
        seed: 9,
        length: 73,
        speakerVoices: [
          { name: "小林", voiceProfile: "清亮年轻男声", linked: true },
        ],
      }
    );
    expect(silent.prompt).not.toContain("Speaker voice profiles:");
    expect(silent.prompt).toContain("Subtle natural ambient room tone");
  });

  it("binds voice profiles when existing (S1)/(S2) tags precede verbs before <d>", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_existing_tags",
        name: "Existing Tags",
        prompt:
          "王总 (S3) 和小林 (S1) 异口同声大喊：<d>[Chinese] 快拔电源！！</d>",
        mode: "i2v",
        seed: 10,
        length: 73,
        speakerVoices: [
          { name: "小林", voiceProfile: "清亮高亢青年男声", linked: true },
          { name: "王总", voiceProfile: "低沉浑厚中年男声", linked: true },
        ],
      }
    );

    expect(resolved.prompt).toContain(
      "Speaker voice profiles: (S3) 王总: 低沉浑厚中年男声. (S1) 小林: 清亮高亢青年男声."
    );
  });

  it("extracts explicit and standalone trailing soundscape into overall_soundscape", () => {
    const explicit = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_snd_explicit",
        name: "Explicit Soundscape",
        prompt:
          "全景镜头中，小林猛蹬地面站起。小林 (S1) 大喊：<d>[Chinese] 拔网线！</d> 音效：转椅滚轮快速滑动摩擦声与急促脚步声。",
        mode: "i2v",
        seed: 31,
        length: 124,
      }
    );
    expect(explicit.extractedSoundscape).toBe("转椅滚轮快速滑动摩擦声与急促脚步声");
    expect(explicit.prompt).toContain(
      "integrated_multimodal_description: [Shot 1] 全景镜头中，小林猛蹬地面站起。小林 (S1) 大喊：<d>[Chinese] 拔网线！</d>"
    );
    expect(explicit.prompt).toContain(
      "Ambient & foley: 转椅滚轮快速滑动摩擦声与急促脚步声."
    );
    expect(explicit.prompt).not.toMatch(/integrated_multimodal_description:[^\n]*转椅滚轮快速滑动摩擦声/);

    const implicit = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_snd_implicit",
        name: "Implicit Soundscape",
        prompt:
          "小林 (S1) 有气无力地问：<d>[Chinese] 下周谁干？</d> 室内安静，伴随办公椅受压轻响。",
        mode: "i2v",
        seed: 32,
        length: 124,
      }
    );
    expect(implicit.extractedSoundscape).toBe("室内安静，伴随办公椅受压轻响");
    expect(implicit.prompt).toContain("Ambient & foley: 室内安静，伴随办公椅受压轻响.");
  });

  it("extracts English SFX: tail and keeps English description in the body", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_sfx_en",
        name: "English SFX",
        prompt:
          "Wide shot. 小林 springs to his feet. 小林 (S1) shouts in frustration: <d>[Chinese] 把你网线拔了！</d> SFX: office chair casters rolling fast, hurried footsteps.",
        mode: "i2v",
        seed: 34,
        length: 124,
        speakerVoices: [
          { name: "小林", voiceProfile: "young male, bright voice", linked: true },
        ],
      }
    );
    expect(resolved.extractedSoundscape).toBe(
      "office chair casters rolling fast, hurried footsteps"
    );
    expect(resolved.prompt).toContain(
      "integrated_multimodal_description: [Shot 1] Wide shot. 小林 springs to his feet. 小林 (S1) shouts in frustration: <d>[Chinese] 把你网线拔了！</d>"
    );
    expect(resolved.prompt).toContain(
      "Ambient & foley: office chair casters rolling fast, hurried footsteps."
    );
    expect(resolved.prompt).not.toMatch(/integrated_multimodal_description:[^\n]*SFX:/);

    const silent = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_sfx_en_silent",
        name: "English SFX Silent",
        prompt:
          "Close-up, static camera, night. A ceramic mug tips over on the desk. SFX: dull thud of ceramic on wood.",
        mode: "i2v",
        seed: 35,
        length: 73,
      }
    );
    expect(silent.extractedSoundscape).toBe("dull thud of ceramic on wood");
    expect(silent.prompt).toContain(
      "integrated_multimodal_description: [Shot 1] Close-up, static camera, night. A ceramic mug tips over on the desk."
    );
    expect(silent.prompt).not.toMatch(/\bno\s|without|silent of/i);
  });

  it("binds every speaker when long English description precedes each line", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_en_bind",
        name: "English Bind",
        prompt:
          "Wide shot. 王总 (S3) sprays out a mouthful of tea and chokes, his voice cracking: <d>[Chinese] 噗——我负责？！</d> 小林 (S1) slowly straightens up, folds his arms across his chest and smirks, while 王总 keeps coughing with a hand over his mouth. 小林 (S1) fires back, holding back a laugh: <d>[Chinese] 王总，按流程，AI不背锅。</d>",
        mode: "i2v",
        seed: 36,
        length: 158,
        speakerVoices: [
          { name: "小林", voiceProfile: "young male, bright tenor.", linked: true },
          { name: "王总", voiceProfile: "middle-aged male, deep baritone", linked: true },
        ],
      }
    );
    expect(resolved.prompt).toContain(
      "Speaker voice profiles: (S3) 王总: middle-aged male, deep baritone. (S1) 小林: young male, bright tenor."
    );
  });

  it("silently sanitizes inline voice profiles and Chinese onomatopoeia outside <d> without touching dialogue", () => {
    const resolved = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_sanitize",
        name: "Sanitize",
        prompt:
          "白天老板办公室，王总右手啪地拍在桌上，滑轮椅向后滚出哐当一声，低沉浑厚带磁性的中低音男声、中气十足，王总 (S3) 喊：<d>[Chinese] 咳！咔嚓一声也不怕！</d> 音效：拍桌闷响。",
        mode: "i2v",
        seed: 33,
        length: 124,
        speakerVoices: [
          { name: "王总", voiceProfile: "低沉浑厚中年男声", linked: true },
        ],
      }
    );

    expect(resolved.sanitizedChanges && resolved.sanitizedChanges.length).toBeGreaterThan(0);
    // Dialogue inside <d> must remain 100% untouched (including 咔嚓)
    expect(resolved.prompt).toContain("<d>[Chinese] 咳！咔嚓一声也不怕！</d>");
    // Narrative outside <d> has voice profile & onomatopoeia stripped
    const descLine = resolved.prompt
      .split("\n")
      .find((l) => l.startsWith("integrated_multimodal_description:")) ?? "";
    expect(descLine).not.toContain("低沉浑厚带磁性的中低音男声");
    expect(descLine).not.toContain("中气十足");
    expect(descLine).not.toContain("啪地");
    expect(descLine).not.toContain("哐当");
    // Voice profile still injected cleanly in overall_soundscape
    expect(resolved.prompt).toContain("Speaker voice profiles: (S3) 王总: 低沉浑厚中年男声.");
    expect(resolved.prompt).toContain("Ambient & foley: 拍桌闷响.");
  });

  it("does not mis-bind anonymous Voiceover (Sx) to an on-screen character from a prior sentence", () => {
    const anonymousVo = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_vo_anon",
        name: "Anonymous Voiceover",
        prompt:
          "Medium close-up freeze-frame portrait, night. 程默 stands completely frozen under the spotlight. Voiceover (S2): <d>[Chinese] 程默，嘴硬晚期。</d> SFX: vinyl crackle.",
        mode: "i2v",
        seed: 41,
        length: 124,
        speakerVoices: [
          { name: "程默", voiceProfile: "Late-20s Chinese male voice", linked: true },
          { name: "旁白", voiceProfile: "Late-20s Chinese female radio voice", linked: false },
        ],
      }
    );
    expect(anonymousVo.prompt).not.toContain("Speaker voice profiles:");

    const explicitNarrator = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_vo_narrator",
        name: "Explicit Narrator Voiceover",
        prompt:
          "Frozen still photograph, slow zoom-in, night. A motionless portrait frame of 程默 under the spotlight. Off-screen narrator 旁白 (S4) comments with dry amusement: <d>[Chinese] 程默，嘴硬晚期。</d> SFX: vinyl crackle.",
        mode: "i2v",
        seed: 42,
        length: 124,
        speakerVoices: [
          { name: "程默", voiceProfile: "Late-20s Chinese male voice", linked: true },
          { name: "旁白", voiceProfile: "Late-20s Chinese female radio voice", linked: false },
        ],
      }
    );
    expect(explicitNarrator.prompt).toContain(
      "Speaker voice profiles: (S4) 旁白: Late-20s Chinese female radio voice."
    );
    expect(explicitNarrator.prompt).not.toContain("(S4) 程默");

    const explicitInnerMonologue = resolveShot(
      { stylePrefix: "", styleSuffix: "", defaults: {} },
      { defaults: {} },
      {
        id: "shot_vo_monologue",
        name: "Explicit Inner Monologue",
        prompt:
          "Close-up, slow push-in. 林晓 sits at her desk staring blankly. 林晓 (S1) inner monologue voiceover: <d>[Chinese] 又加班到十一点。</d> SFX: faint computer fan hum.",
        mode: "i2v",
        seed: 43,
        length: 124,
        speakerVoices: [
          { name: "林晓", voiceProfile: "Late-20s Chinese female voice, flat tired tone", linked: true },
        ],
      }
    );
    expect(explicitInnerMonologue.prompt).toContain(
      "Speaker voice profiles: (S1) 林晓: Late-20s Chinese female voice, flat tired tone."
    );
  });
});

describe("JobSchema", () => {
  it("validates explore-colab compatible job.json payloads", () => {
    const parsed = JobSchema.parse({
      gpu: "A100,L4,G4",
      session: "h3-koufuju",
      defaults: {
        width: 960,
        height: 544,
        length: 124,
        steps: 4,
        fps: 24.0,
        ref_image_size: "match",
      },
      shots: [
        {
          id: "shot01",
          mode: "ref2va",
          ref_images: ["refs/char_yuanye.png"],
          seed: 5101,
          prompt: "hello",
        },
        {
          id: "shot02",
          mode: "i2v",
          ref_image: "refs/shot02.png",
          last_frame: "refs/shot02_end.png",
          middle_frames: [{ image: "refs/shot02_mid.png", position: 50 }],
          seed: 5102,
          prompt: "world",
          length: 73,
        },
      ],
    });
    expect(parsed.shots).toHaveLength(2);
    expect(parsed.shots[0].mode).toBe("ref2va");
  });
});
