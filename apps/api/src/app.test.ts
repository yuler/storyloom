import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "./app";
import { createDb, type DbContext } from "./db";

let tmpDir: string;
let dbCtx: DbContext;
let app: ReturnType<typeof createApp>;
const prevHome = process.env.STORYLOOM_HOME;

beforeAll(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-test-"));
  process.env.STORYLOOM_HOME = tmpDir;
  dbCtx = createDb();
  app = createApp(dbCtx.db);
});

afterAll(() => {
  dbCtx.sqlite.close();
  if (prevHome === undefined) {
    delete process.env.STORYLOOM_HOME;
  } else {
    process.env.STORYLOOM_HOME = prevHome;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("Storyloom REST API", () => {
  it("creates projects, episodes, saves canvas, and syncs shots", async () => {
    const pRes = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Rainy Night",
        stylePrefix: "Cinematic",
        styleSuffix: "No BGM.",
        defaults: { width: 960, height: 544, steps: 8 },
      }),
    });
    expect(pRes.status).toBe(201);
    const project = (await pRes.json()) as {
      id: string;
      name: string;
      episodes: Array<{ id: string; name: string }>;
    };
    expect(project.name).toBe("Rainy Night");
    expect(project.episodes).toHaveLength(1);
    expect(project.episodes[0].name).toBe("第 1 集");

    const epRes = await app.request(`/api/projects/${project.id}/episodes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "EP01" }),
    });
    expect(epRes.status).toBe(201);
    const episode = (await epRes.json()) as { id: string };

    const shotRes = await app.request("/api/shots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        episodeId: episode.id,
        name: "Shot 01",
        prompt: "Walking in the rain",
        mode: "i2v",
        seed: 3101,
      }),
    });
    expect(shotRes.status).toBe(201);
    const shot = (await shotRes.json()) as { id: string; seed: number };
    expect(shot.seed).toBe(3101);

    const canvasRes = await app.request(`/api/episodes/${episode.id}/canvas`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodes: [
          {
            id: `node_${shot.id}`,
            type: "shot",
            position: { x: 100, y: 200 },
            data: { shotId: shot.id },
          },
        ],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      }),
    });
    expect(canvasRes.status).toBe(200);

    const fetchedEpRes = await app.request(`/api/episodes/${episode.id}`);
    expect(fetchedEpRes.status).toBe(200);
    const fetchedEp = (await fetchedEpRes.json()) as {
      canvas: { nodes: Array<{ id: string }> };
      shots: Array<{ id: string }>;
    };
    expect(fetchedEp.canvas.nodes).toHaveLength(1);
    expect(fetchedEp.shots).toHaveLength(1);
  });

  it("creates characters, uploads character images, and switches defaults", async () => {
    const cRes = await app.request("/api/characters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "原野",
        description: "爱喝牛栏山",
        outfit: "亮橙卫衣",
      }),
    });
    expect(cRes.status).toBe(201);
    const char = (await cRes.json()) as { id: string };

    const form1 = new FormData();
    form1.append("label", "真人头像");
    form1.append(
      "file",
      new File([new Uint8Array([137, 80, 78, 71])], "avatar.png", {
        type: "image/png",
      })
    );
    const img1Res = await app.request(`/api/characters/${char.id}/images`, {
      method: "POST",
      body: form1,
    });
    expect(img1Res.status).toBe(201);
    const after1 = (await img1Res.json()) as {
      images: Array<{ id: string; isDefault: boolean; assetUrl: string }>;
    };
    expect(after1.images).toHaveLength(1);
    expect(after1.images[0].isDefault).toBe(true);

    const fileRes = await app.request(after1.images[0].assetUrl);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get("content-type")).toBe("image/png");

    const form2 = new FormData();
    form2.append("label", "Q 版定妆");
    form2.append("isDefault", "true");
    form2.append(
      "file",
      new File([new Uint8Array([137, 80, 78, 71])], "q.png", {
        type: "image/png",
      })
    );
    const img2Res = await app.request(`/api/characters/${char.id}/images`, {
      method: "POST",
      body: form2,
    });
    expect(img2Res.status).toBe(201);
    const after2 = (await img2Res.json()) as {
      images: Array<{ id: string; label: string; isDefault: boolean }>;
    };
    expect(after2.images).toHaveLength(2);
    expect(after2.images.find((i) => i.label === "Q 版定妆")?.isDefault).toBe(
      true
    );
    expect(after2.images.find((i) => i.label === "真人头像")?.isDefault).toBe(
      false
    );
  });

  it("limits reference images to 3 and allows unlimited portrait/detail images", async () => {
    const cRes = await app.request("/api/characters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "苏晚" }),
    });
    const char = (await cRes.json()) as { id: string };

    const upload = (kind?: string) => {
      const form = new FormData();
      if (kind) form.append("kind", kind);
      form.append(
        "file",
        new File([new Uint8Array([137, 80, 78, 71])], "x.png", {
          type: "image/png",
        })
      );
      return app.request(`/api/characters/${char.id}/images`, {
        method: "POST",
        body: form,
      });
    };

    expect((await upload()).status).toBe(201);
    expect((await upload("reference")).status).toBe(201);
    expect((await upload("reference")).status).toBe(201);
    expect((await upload("reference")).status).toBe(400);
    expect((await upload("bogus")).status).toBe(400);

    expect((await upload("portrait")).status).toBe(201);
    expect((await upload("portrait")).status).toBe(201);
    const last = await upload("detail");
    expect(last.status).toBe(201);
    const withAll = (await last.json()) as {
      images: Array<{ id: string; kind: string }>;
    };
    expect(withAll.images.map((i) => i.kind)).toEqual([
      "reference",
      "reference",
      "reference",
      "portrait",
      "portrait",
      "detail",
    ]);

    // Moving a detail image into "reference" is blocked while 3 already exist.
    const detail = withAll.images[5];
    const patchRes = await app.request(
      `/api/characters/${char.id}/images/${detail.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "reference" }),
      }
    );
    expect(patchRes.status).toBe(400);
  });

  it("generates and persists the Gemini prompt set via DeepSeek", async () => {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    try {
      const cRes = await app.request("/api/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "林深",
          description: "冷静沉着，短黑发",
          outfit: "深灰风衣、黑色高领毛衣",
        }),
      });
      expect(cRes.status).toBe(201);
      const char = (await cRes.json()) as { id: string };

      // 1. Missing key returns 503
      // Empty string (not delete) so a real key in .env is not loaded in.
      process.env.DEEPSEEK_API_KEY = "";
      const noKeyRes = await app.request(
        `/api/characters/${char.id}/generate-prompts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hint: "电影感写实" }),
        }
      );
      expect(noKeyRes.status).toBe(503);

      // 2. With key + mocked fetch, returns and persists prompts
      process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
      const mockedApp = createApp(dbCtx.db, {
        fetchImpl: (async (_url, init) => {
          const auth =
            init?.headers && !Array.isArray(init.headers)
              ? (init.headers as Record<string, string>).Authorization
              : "";
          expect(auth).toBe("Bearer test-deepseek-key");
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      prompts: {
                        character_sheet:
                          "Q-style Live2D character design sheet of Lin Shen in charcoal trench coat with full-body turnaround views, expressions, outfit details, and black watch accessory callout.",
                      },
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }) as typeof fetch,
      });

      const genRes = await mockedApp.request(
        `/api/characters/${char.id}/generate-prompts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hint: "日系 Q 版" }),
        }
      );
      expect(genRes.status).toBe(200);
      const updated = (await genRes.json()) as {
        geminiPrompts: {
          items: Array<{ key: string; kind: string; prompt: string }>;
          language: string;
          hint: string;
        } | null;
      };
      expect(updated.geminiPrompts?.items).toHaveLength(1);
      expect(updated.geminiPrompts?.items[0].key).toBe("character_sheet");
      expect(updated.geminiPrompts?.items[0].kind).toBe("portrait");
      expect(updated.geminiPrompts?.items[0].prompt).toContain("Lin Shen");
      expect(updated.geminiPrompts?.language).toBe("zh");
      expect(updated.geminiPrompts?.hint).toBe("日系 Q 版");

      // Verify persistence on GET
      const getRes = await mockedApp.request(`/api/characters/${char.id}`);
      expect(getRes.status).toBe(200);
      const fetched = (await getRes.json()) as typeof updated;
      expect(fetched.geminiPrompts?.items).toEqual(
        updated.geminiPrompts?.items
      );
    } finally {
      if (prevKey === undefined) {
        delete process.env.DEEPSEEK_API_KEY;
      } else {
        process.env.DEEPSEEK_API_KEY = prevKey;
      }
    }
  });

  it("generates, persists, and updates an episode storyboard via DeepSeek", async () => {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    try {
      const pRes = await app.request("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Storyboard Demo",
          stylePrefix: "2D 国漫 Q 版",
        }),
      });
      expect(pRes.status).toBe(201);
      const proj = (await pRes.json()) as {
        id: string;
        episodes: Array<{ id: string; name: string }>;
      };
      const epId = proj.episodes[0].id;

      const cRes = await app.request("/api/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "小橘",
          outfit: "黄色雨衣",
          description: "元气少女",
        }),
      });
      const char = (await cRes.json()) as { id: string };

      // 1. Missing key returns 503
      process.env.DEEPSEEK_API_KEY = "";
      const noKeyRes = await app.request(
        `/api/episodes/${epId}/storyboard/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            story: "雨夜小橘在公交站偶遇流浪猫",
            durationSec: 10,
            shotCount: 2,
            characterIds: [char.id],
          }),
        }
      );
      expect(noKeyRes.status).toBe(503);

      // 2. Mocked DeepSeek returns 2 shots with imagePrompt + videoPrompt
      process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
      const mockedApp = createApp(dbCtx.db, {
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      shots: [
                        {
                          title: "雨夜公交站",
                          durationSec: 5,
                          characterIds: [char.id],
                          imagePrompt: "16:9 画面，小橘穿黄色雨衣站在昏黄路灯下的公交站",
                          videoPrompt: "雨水顺着伞沿滴落，小橘低头听见微弱猫叫",
                        },
                        {
                          title: "纸箱里的小猫",
                          durationSec: 5,
                          characterIds: ["小橘"],
                          imagePrompt: "近景，小橘蹲在长椅旁打开湿漉漉的纸箱，里面有一只橘猫",
                          videoPrompt: "小橘惊喜地伸出手，小猫轻轻蹭她的指尖",
                        },
                      ],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )) as unknown as typeof fetch,
      });

      const genRes = await mockedApp.request(
        `/api/episodes/${epId}/storyboard/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            story: "雨夜小橘在公交站偶遇流浪猫",
            durationSec: 10,
            shotCount: 2,
            characterIds: [char.id],
            styleHint: "吉卜力暖色",
          }),
        }
      );
      expect(genRes.status).toBe(200);
      const generated = (await genRes.json()) as {
        story: string;
        durationSec: number;
        shots: Array<{
          id: string;
          order: number;
          title: string;
          characterIds: string[];
          imagePrompt: string;
          videoPrompt: string;
          imageAssetUrl?: string | null;
        }>;
      };
      expect(generated.shots).toHaveLength(2);
      expect(generated.shots[0].characterIds).toEqual([char.id]);
      // Name fallback should also resolve to char.id
      expect(generated.shots[1].characterIds).toEqual([char.id]);

      // 3. PUT storyboard persists image binding
      const updatedPayload = {
        ...generated,
        shots: generated.shots.map((s, idx) =>
          idx === 0
            ? { ...s, imageAssetId: "ast_1", imageAssetUrl: "/api/assets/ast_1/file" }
            : s
        ),
      };
      const putRes = await mockedApp.request(
        `/api/episodes/${epId}/storyboard`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updatedPayload),
        }
      );
      expect(putRes.status).toBe(200);

      const getEpRes = await mockedApp.request(`/api/episodes/${epId}`);
      expect(getEpRes.status).toBe(200);
      const ep = (await getEpRes.json()) as {
        storyboard: typeof updatedPayload | null;
      };
      expect(ep.storyboard?.shots[0].imageAssetUrl).toBe(
        "/api/assets/ast_1/file"
      );
    } finally {
      if (prevKey === undefined) {
        delete process.env.DEEPSEEK_API_KEY;
      } else {
        process.env.DEEPSEEK_API_KEY = prevKey;
      }
    }
  });
});
