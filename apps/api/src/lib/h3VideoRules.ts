/**
 * Shared MiniMax H3 `videoPrompt` authoring rules for the DeepSeek storyboard
 * generator and single-shot refine. Keep in sync with
 * `skills/storyloom/references/prompt-authoring.md` §4.
 *
 * Rationale (MiniMax official prompt guide + vllm-omni#8905): H3 tends to read
 * Chinese description text outside `<d>` aloud; English description with only
 * the dialogue in Chinese keeps speech confined to the tagged lines. H3 runs at
 * cfg 1 with no negative branch, so "no X" phrasing adds X.
 */
export const H3_VIDEO_PROMPT_RULES: readonly string[] = [
  "【语言分区（极其重要，防串词）】videoPrompt 中除 <d> 标签内的台词外，全部用简洁英文书写（镜头运动、动作、表情、说话语气、音效）。<d> 内只放语言标签与中文原话：<d>[Chinese] 原话</d>。MiniMax H3 会把标签外的中文描述（如「小林双眼放大」）误读进人声轨，英文描述可避免串词。角色名保留中文原名并紧跟稳定编号，如 小林 (S1)，其余一律英文。",
  "【只用正向描述】H3 以 cfg 1 运行、没有负向分支，任何「no X / without X / don't / 无对白 / 不要字幕 / silent」都会反向加入该概念。严禁写否定或禁令句；安静环境用具体底噪表达（如 SFX: faint computer fan hum and distant keyboard taps.）。",
  "【英文极简白描】只写可见的肢体幅度、运动速度、面部微表情与道具物理变化。严禁比喻（like a deflated balloon、as if）、拟声词（bang、crash、whoosh、click，以及任何中文拟声词）和抽象内心词（in despair、heartbroken），改写为可见表情（eyes go blank, mouth corners turn down）。",
  "【分区语序】① 视觉动作与运镜 → ② 说话人 + 简短英文语气：小林 (S1) shouts in frustration: <d>[Chinese] 原话</d> → ③ 末句以 SFX: 开头写客观物理声源与环境底噪（英文）。多轮对白按「动作 + 台词」交替，但两句台词之间的动作尽量短，能挪到第一句台词前的动作就挪到前面。系统会把 SFX: 自动抽离进 H3 音轨槽位。",
  "【不抄写固定声线】只写说话人中文名、编号与本镜即时语气（weakly asks / whispers / shouts in frustration），不要写角色固定声线（如 bright high-pitched young male voice, fast pace）——系统会自动注入声线设定。",
  "【不写光色】严禁 cold blue light、warm yellow light、natural light、morning light 这类布光色调词，时间只写 daytime / night / early morning；光影只写在 imagePrompt。",
  "【画外音模板】画外音/内心独白默认单首帧微推。画面有人物：The person on screen stays still with lips closed throughout. Voiceover (S1): <d>[Chinese] 原话</d> SFX: ...；画面无人物（空镜/道具特写）：省去闭嘴句，直接写客观画面 + Voiceover (S1): <d>[Chinese] 原话</d> SFX: ...。",
  "【无对白镜头】纯英文视觉白描 + 末句 SFX: ...，不出现任何说话动词或旁白词（narration、voiceover、commentary）。",
  "【规避画面浮字】只写看得见、听得见的内容；不写字幕、caption、水印；手机/屏幕特写旁避免堆砌抽象形容词，通知类写具体动作（The phone vibrates repeatedly on the desk）。",
  "【正反例】",
  "  Bad：小林像弹簧一样弹起，转椅被撞得哗啦滑开，偏清亮高亢的青年男声大喊：<d>[Chinese] 把你网线拔了！</d> 伴随脚步扑腾声。",
  "  Good：Wide shot. 小林 (S1) kicks off the floor and springs to his feet; the office chair behind him rolls back fast. 小林 (S1) shouts in frustration: <d>[Chinese] 把你网线拔了！</d> SFX: office chair casters rolling fast, hurried footsteps, low air-conditioner hum.",
  "  Good（画外音）：Close-up, slow push-in. 林晓 sits at her desk staring blankly. The person on screen stays still with lips closed throughout. Voiceover (S1): <d>[Chinese] 又加班到十一点。</d> SFX: quiet office, faint computer fan hum and distant keyboard taps.",
  "  Good（无对白）：Close-up, static camera, night. An elbow knocks a ceramic mug over on the desk; the mug rolls half a turn and tea spreads across the surface. SFX: dull thud of ceramic on wood, liquid spilling across the desk.",
];
