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

    expect(systemPrompt).toContain("<d>[Chinese]");
    expect(systemPrompt).toContain("严禁把对白放进任何引号");
    expect(systemPrompt).toContain("(S1)");
    expect(systemPrompt).not.toContain("用中文双引号写出要说的原话");
    expect(systemPrompt).not.toContain("严禁要求画面出现字幕");
    expect(shots[0]?.videoPrompt).toBe(
      "原野大声问道：<d>[Chinese] 啥？不是早就确定小棉袄了吗？</d>"
    );
  });
});
