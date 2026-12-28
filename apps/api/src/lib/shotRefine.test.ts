import { afterEach, describe, expect, it } from "bun:test";
import { refineShotContent } from "./shotRefine";

describe("refineShotContent", () => {
  const prevProvider = process.env.TEXT_MODEL_PROVIDER;
  const prevDsKey = process.env.DEEPSEEK_API_KEY;
  const prevGmKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (prevProvider === undefined) delete process.env.TEXT_MODEL_PROVIDER;
    else process.env.TEXT_MODEL_PROVIDER = prevProvider;
    if (prevDsKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = prevDsKey;
    if (prevGmKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGmKey;
  });

  it("targets Google Gemini rules when refining imagePrompt", async () => {
    process.env.TEXT_MODEL_PROVIDER = "google";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    let capturedSystem = "";

    const res = await refineShotContent(
      {
        target: "imagePrompt",
        instruction: "镜头拉近成过肩近景",
        title: "推门瞬间",
        durationSec: 6,
        mode: "i2v",
        imagePrompt: "一个人在书店门口",
        videoPrompt: "无对白，门铃响起",
        subtitle: "",
      },
      (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          systemInstruction?: { parts?: Array<{ text?: string }> };
        };
        capturedSystem = body.systemInstruction?.parts?.[0]?.text ?? "";
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        imagePrompt: "过肩近景，暖木色旧书店门口，满画幅无边框。",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(capturedSystem).toContain("Google Gemini 首帧图生成");
    expect(capturedSystem).not.toContain("MiniMax H3");
    expect(res).toEqual({
      imagePrompt: "过肩近景，暖木色旧书店门口，满画幅无边框。",
    });
  });

  it("targets MiniMax H3 rules and formats dialogue tags when refining videoPrompt", async () => {
    process.env.TEXT_MODEL_PROVIDER = "deepseek";
    process.env.DEEPSEEK_API_KEY = "test-ds-key";
    let capturedSystem = "";

    const res = await refineShotContent(
      {
        target: "videoPrompt",
        title: "惊喜对话",
        durationSec: 8,
        mode: "i2v",
        imagePrompt: "客厅中景",
        videoPrompt: "原野问怎么回事",
        subtitle: "",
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
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    videoPrompt: "镜头缓慢推进，原野 (S1) 笑着说：“真没想到啊！”",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch
    );

    expect(capturedSystem).toContain("MiniMax H3");
    expect(capturedSystem).toContain("语言分区");
    expect(capturedSystem).toContain("不抄写固定声线");
    expect(capturedSystem).not.toContain("纯中文极简白描");
    expect(res.videoPrompt).toBe(
      "镜头缓慢推进，原野 (S1) 笑着说：<d>[Chinese] 真没想到啊！</d>"
    );
  });

  it("targets timestamped multi-line subtitles when refining subtitle", async () => {
    process.env.TEXT_MODEL_PROVIDER = "deepseek";
    process.env.DEEPSEEK_API_KEY = "test-ds-key";

    const res = await refineShotContent(
      {
        target: "subtitle",
        title: "长口播",
        durationSec: 10,
        mode: "i2v",
        imagePrompt: "白板前",
        videoPrompt:
          "主角 (S1) 讲解：<d>[Chinese] 第一步先看配料表，第二步再看碳水含量。</d>",
        subtitle: "第一步先看配料表，第二步再看碳水含量。",
      },
      (async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    subtitle: "[0.3-4.2] 第一步先看配料表\n[4.6-8.8] 第二步再看碳水含量",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )) as unknown as typeof fetch
    );

    expect(res.subtitle).toBe(
      "[0.3-4.2] 第一步先看配料表\n[4.6-8.8] 第二步再看碳水含量"
    );
  });

  it("supports adding/updating multi-keyframe prompts during shot refine", async () => {
    process.env.TEXT_MODEL_PROVIDER = "deepseek";
    process.env.DEEPSEEK_API_KEY = "test-ds-key";

    const res = await refineShotContent(
      {
        target: "all",
        instruction: "给这个长镜头加一个 50% 中间帧和尾帧",
        title: "推门回眸",
        durationSec: 8,
        mode: "i2v",
        imagePrompt: "门外手握门把",
        keyframePrompts: [{ role: "first", prompt: "门外手握门把" }],
        videoPrompt: "推开门走进屋里回头笑",
        subtitle: "",
      },
      (async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    imagePrompt: "门外手握门把，暖光中景",
                    keyframePrompts: [
                      { role: "first", prompt: "门外手握门把，暖光中景" },
                      { role: "middle", position: 50, prompt: "推开木门迈步进屋" },
                      { role: "last", prompt: "在玄关回头微笑近景" },
                    ],
                    videoPrompt: "镜头跟随推门进屋，最终停留在她回头微笑的近景，门轴轻响。",
                    subtitle: "",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )) as unknown as typeof fetch
    );

    expect(res.imagePrompt).toBe("门外手握门把，暖光中景");
    expect(res.keyframePrompts).toEqual([
      { role: "first", prompt: "门外手握门把，暖光中景" },
      { role: "middle", position: 50, prompt: "推开木门迈步进屋" },
      { role: "last", prompt: "在玄关回头微笑近景" },
    ]);
  });
});
