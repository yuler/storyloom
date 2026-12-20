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
    const project = (await pRes.json()) as { id: string; name: string };
    expect(project.name).toBe("Rainy Night");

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

  it("generates and persists Gemini portrait & full-body prompts via DeepSeek", async () => {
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
      delete process.env.DEEPSEEK_API_KEY;
      const noKeyRes = await app.request(
        `/api/characters/${char.id}/generate-prompts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hint: "电影感写实", language: "en" }),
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
                      portraitPrompt:
                        "Studio costume portrait of Lin Shen in charcoal trench coat.",
                      fullBodyPrompt:
                        "Full-body standing reference photo of Lin Shen head to toe.",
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
          body: JSON.stringify({ hint: "电影感写实", language: "en" }),
        }
      );
      expect(genRes.status).toBe(200);
      const updated = (await genRes.json()) as {
        geminiPrompts: {
          portraitPrompt: string;
          fullBodyPrompt: string;
          language: string;
          hint: string;
        } | null;
      };
      expect(updated.geminiPrompts?.portraitPrompt).toContain("Lin Shen");
      expect(updated.geminiPrompts?.fullBodyPrompt).toContain("Full-body");
      expect(updated.geminiPrompts?.language).toBe("en");
      expect(updated.geminiPrompts?.hint).toBe("电影感写实");

      // Verify persistence on GET
      const getRes = await mockedApp.request(`/api/characters/${char.id}`);
      expect(getRes.status).toBe(200);
      const fetched = (await getRes.json()) as typeof updated;
      expect(fetched.geminiPrompts?.portraitPrompt).toBe(
        updated.geminiPrompts?.portraitPrompt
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
