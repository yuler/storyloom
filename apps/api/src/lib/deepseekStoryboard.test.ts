import { afterEach, describe, expect, it } from "bun:test";
import { generateEpisodeStoryboard } from "./deepseekStoryboard";

describe("generateEpisodeStoryboard", () => {
  const prevKey = process.env.DEEPSEEK_API_KEY;

  afterEach(() => {
    if (prevKey === undefined) {
      delete process.env.DEEPSEEK_API_KEY;
    } else {
      process.env.DEEPSEEK_API_KEY = prevKey;
    }
  });

  it("requires H3 dialogue tags and rewrites quoted lines from the model", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let systemPrompt = "";

    const shots = await generateEpisodeStoryboard(
      {
        story: "原野追问小棉袄怎么变成皮夹克",
        durationSec: 4,
        shotCount: 1,
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        systemPrompt = body.messages[0]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "原野询问",
                        durationSec: 4,
                        videoPrompt:
                          "原野大声问道：“啥？不是早就确定小棉袄了吗？”",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(systemPrompt).toContain('所有镜头统一设为 mode="i2v"');
    expect(systemPrompt).toContain("<d>[Chinese]");
    expect(systemPrompt).toContain("严禁把对白放进任何引号");
    expect(systemPrompt).toContain("(S1)");
    expect(systemPrompt).toContain("规避画面浮字");
    expect(systemPrompt).toContain("cold blue light");
    expect(systemPrompt).toContain("不写光色");
    expect(systemPrompt).toContain("不要加「角色名：」或「人名：」前缀");
    expect(systemPrompt).toContain("每个分镜都必须有适当的声音");
    expect(systemPrompt).toContain("不要每个分镜都强行开口");
    expect(systemPrompt).toContain("语言分区");
    expect(systemPrompt).toContain("只用正向描述");
    expect(systemPrompt).toContain("SFX:");
    expect(systemPrompt).toContain("不抄写固定声线");
    expect(systemPrompt).not.toContain("纯中文极简白描");
    expect(systemPrompt).not.toContain("必要时可带说话人");
    expect(systemPrompt).not.toContain("光线色调与角色站位");
    expect(systemPrompt).not.toContain("用中文双引号写出要说的原话");
    expect(systemPrompt).not.toContain("严禁要求画面出现字幕");
    expect(shots[0]?.videoPrompt).toBe(
      "原野大声问道：<d>[Chinese] 啥？不是早就确定小棉袄了吗？</d>"
    );
  });

  it("steers Chinese dialogue shots toward i2v in auto modeStrategy", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let systemPrompt = "";

    await generateEpisodeStoryboard(
      {
        story: "原野和李明星对话",
        durationSec: 8,
        modeStrategy: "auto",
        characters: [
          { id: "chr_1", name: "原野", description: "短寸", outfit: "卫衣" },
        ],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        systemPrompt = body.messages[0]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "对话",
                        durationSec: 4,
                        mode: "i2v",
                        characterIds: ["chr_1"],
                        imagePrompt: "原野坐在桌前",
                        videoPrompt: "原野 (S1) 说：<d>[Chinese] 准备好了。</d>",
                        subtitle: "准备好了。",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(systemPrompt).toContain('所有带中文对白的镜头默认优先设为 mode="i2v"');
    expect(systemPrompt).toContain("适合无对白的单人或双人中近景/特写");
  });

  it("lets AI decide shot count and duration when both are omitted", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let systemPrompt = "";
    let userPrompt = "";

    await generateEpisodeStoryboard(
      {
        story: "一只猫在窗台看雨，忽然跳下去追蝴蝶",
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        systemPrompt = body.messages[0]?.content ?? "";
        userPrompt = body.messages[1]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "窗台观雨",
                        durationSec: 4,
                        videoPrompt: "无对白，窗外细雨滴答作响。",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(systemPrompt).toContain("未指定分镜数量与目标总时长");
    expect(systemPrompt).toContain("自主决定最合适的分镜数量与每镜时长");
    expect(userPrompt).not.toContain("目标总时长");
    expect(userPrompt).not.toContain("指定分镜数");
  });

  it("lets AI decide per-shot duration when only shotCount is provided", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let systemPrompt = "";
    let userPrompt = "";

    await generateEpisodeStoryboard(
      {
        story: "两人推门进入旧书店",
        shotCount: 3,
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        systemPrompt = body.messages[0]?.content ?? "";
        userPrompt = body.messages[1]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "推门而入",
                        durationSec: 4,
                        videoPrompt: "无对白，门铃清脆作响。",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(systemPrompt).toContain("严格拆分为 3 个分镜镜头");
    expect(systemPrompt).toContain("自行决定每镜时长");
    expect(userPrompt).not.toContain("目标总时长");
    expect(userPrompt).toContain("指定分镜数：3 镜");
  });

  it("asks DeepSeek for enough output tokens to return a full storyboard JSON", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let maxTokens: number | undefined;

    await generateEpisodeStoryboard(
      {
        story: "两人推门进入旧书店",
        shotCount: 3,
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          max_tokens?: number;
        };
        maxTokens = body.max_tokens;
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "推门而入",
                        durationSec: 4,
                        videoPrompt: "无对白，门铃清脆作响。",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(maxTokens).toBeGreaterThanOrEqual(16384);
  });

  it("reports truncated DeepSeek output instead of a generic invalid JSON error", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";

    await expect(
      generateEpisodeStoryboard(
        {
          story: "控糖知识讲解要拆成很多镜头",
          shotCount: 50,
          characters: [],
        },
        (async (_url, _init) =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  finish_reason: "length",
                  message: {
                    content:
                      '{"shots":[{"title":"开场","durationSec":4,"videoPrompt":"近景，余乐站在白板旁"',
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )) as typeof fetch
      )
    ).rejects.toThrow("DeepSeek 输出被截断，请重试");
  });

  it("allows 3~10s shot durations, preserves scripted durations, and clamps above 10s", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let systemPrompt = "";

    const shots = await generateEpisodeStoryboard(
      {
        story: "S01 (0:00-0:07, 7s) 开场；S02 (0:07-0:15, 8s) 转场",
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        systemPrompt = body.messages[0]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "开场",
                        durationSec: 7,
                        videoPrompt: "无对白，键盘清脆敲击声。",
                      },
                      {
                        title: "转场",
                        durationSec: 8,
                        videoPrompt: "无对白，咖啡吸管声。",
                      },
                      {
                        title: "超长镜",
                        durationSec: 12.6,
                        videoPrompt: "无对白，环境底噪。",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(systemPrompt).toContain("3~10 秒");
    expect(systemPrompt).toContain("优先严格保留脚本标注的单镜时长");
    expect(systemPrompt).toContain("约 3~3.5 个汉字/秒");
    expect(systemPrompt).toContain("接力长镜头");
    expect(shots.map((s) => s.durationSec)).toEqual([7, 8, 10]);
  });

  it("defaults to balanced multi-keyframe strategy and enforces first_only and longTakeStrategy when requested", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let balancedSystem = "";
    let firstOnlySystem = "";

    const balancedShots = await generateEpisodeStoryboard(
      {
        story: "三人深夜斗地主连环炸弹高潮",
        longTakeStrategy: "more",
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        balancedSystem = body.messages[0]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "连环炸弹秀",
                        durationSec: 8,
                        imagePrompt: "余乐手握王炸起势",
                        keyframes: [
                          { role: "first", prompt: "余乐手握王炸起势" },
                          { role: "middle", position: 50, prompt: "桌面爆炸特效" },
                          { role: "last", prompt: "对手眼神呆滞定格" },
                        ],
                        videoPrompt: "余乐急速甩牌，桌面炸裂，对手瞬间呆滞。",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(balancedSystem).toContain("精准克制多帧");
    expect(balancedSystem).toContain("同镜多帧红线");
    expect(balancedSystem).toContain("接力长镜头策略（more：积极规划）");
    expect(balancedShots[0].keyframes?.map((k) => k.role)).toEqual([
      "first",
      "middle",
      "last",
    ]);

    const firstOnlyShots = await generateEpisodeStoryboard(
      {
        story: "三人深夜斗地主",
        keyframeStrategy: "first_only",
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        firstOnlySystem = body.messages[0]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "开局",
                        durationSec: 5,
                        imagePrompt: "洗牌首帧",
                        keyframes: [
                          { role: "first", prompt: "洗牌首帧" },
                          { role: "last", prompt: "应该被过滤的尾帧" },
                        ],
                        videoPrompt: "洗牌声清脆。",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(firstOnlySystem).toContain("仅首帧");
    expect(firstOnlyShots[0].keyframes?.map((k) => k.role)).toEqual(["first"]);
  });

  it("defaults live_action_vertical to balanced lean keyframes and enforces chained long takes per >=60s scene", async () => {
    process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
    let capturedSystem = "";

    await generateEpisodeStoryboard(
      {
        story: "雨夜电梯厅对峙与规则反杀",
        durationSec: 90,
        productionPreset: "live_action_vertical",
        characters: [],
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        capturedSystem = body.messages[0]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      {
                        title: "长镜入场 1",
                        durationSec: 7,
                        imagePrompt: "Medium shot of hallway entrance",
                        keyframes: [
                          { role: "first", prompt: "Medium shot of hallway entrance" },
                          { role: "last", prompt: "He stops at the elevator" },
                        ],
                        videoPrompt: "Slow tracking shot forward. SFX: rain and footsteps.",
                      },
                      {
                        title: "长镜入场 2",
                        durationSec: 7,
                        continueFromPrev: true,
                        imagePrompt: "He stops at the elevator",
                        keyframes: [
                          { role: "first", prompt: "He stops at the elevator" },
                          { role: "last", prompt: "He holds up the black token" },
                        ],
                        videoPrompt: "Camera continues pushing in as he raises the token. SFX: elevator chime.",
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(capturedSystem).toContain("精准克制多帧");
    expect(capturedSystem).toContain("纯对白正反打、微表情变化");
    expect(capturedSystem).toContain("严禁整场 0 组接力长镜");
    expect(capturedSystem).toContain("默认不强配尾帧");
  });
});
