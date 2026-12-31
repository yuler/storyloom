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

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-test-"));
  process.env.STORYLOOM_HOME = tmpDir;
  dbCtx = await createDb();
  app = createApp(dbCtx.db);
});

afterAll(() => {
  dbCtx.close();
  if (prevHome === undefined) {
    delete process.env.STORYLOOM_HOME;
  } else {
    process.env.STORYLOOM_HOME = prevHome;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("Storyloom REST API", () => {
  it("reorders characters", async () => {
    const json = { "Content-Type": "application/json" };
    const make = async (name: string) =>
      ((await (
        await app.request("/api/characters", {
          method: "POST",
          headers: json,
          body: JSON.stringify({ name }),
        })
      ).json()) as { id: string }).id;
    const [a, b, c] = [await make("A"), await make("B"), await make("C")];

    const res = await app.request("/api/characters/order", {
      method: "PUT",
      headers: json,
      body: JSON.stringify({ ids: [c, a, b] }),
    });
    expect(res.status).toBe(200);

    const list = (await (await app.request("/api/characters")).json()) as Array<{ id: string }>;
    const order = list.map((x) => x.id).filter((id) => [a, b, c].includes(id));
    expect(order).toEqual([c, a, b]);
  });

  it("archives and restores a project, and renames its first episode", async () => {
    const json = { "Content-Type": "application/json" };
    const created = (await (
      await app.request("/api/projects", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ name: "Archive Me" }),
      })
    ).json()) as { id: string; archivedAt: string | null; episodes: Array<{ id: string }> };
    expect(created.archivedAt).toBeNull();

    const renamed = await app.request(`/api/episodes/${created.episodes[0].id}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ name: "全集" }),
    });
    expect(((await renamed.json()) as { name: string }).name).toBe("全集");

    const archived = (await (
      await app.request(`/api/projects/${created.id}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ archived: true }),
      })
    ).json()) as { archivedAt: string | null };
    expect(archived.archivedAt).toBeTruthy();

    const restored = (await (
      await app.request(`/api/projects/${created.id}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ archived: false }),
      })
    ).json()) as { archivedAt: string | null };
    expect(restored.archivedAt).toBeNull();

    const epId = created.episodes[0].id;
    const epArchived = (await (
      await app.request(`/api/episodes/${epId}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ archived: true }),
      })
    ).json()) as { archivedAt: string | null };
    expect(epArchived.archivedAt).toBeTruthy();

    const projectAfterEpArchive = (await (
      await app.request(`/api/projects/${created.id}`)
    ).json()) as { episodes: Array<{ id: string; archivedAt: string | null }> };
    expect(projectAfterEpArchive.episodes[0].archivedAt).toBe(
      epArchived.archivedAt
    );

    const epRestored = (await (
      await app.request(`/api/episodes/${epId}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({ archived: false }),
      })
    ).json()) as { archivedAt: string | null };
    expect(epRestored.archivedAt).toBeNull();
  });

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
        summary: "硬朗方脸、爱喝牛栏山",
        description: "爱喝牛栏山",
      }),
    });
    expect(cRes.status).toBe(201);
    const char = (await cRes.json()) as { id: string };

    const form1 = new FormData();
    form1.append("kind", "portrait");
    form1.append("label", "定妆照 1");
    form1.append(
      "file",
      new File([new Uint8Array([137, 80, 78, 71])], "portrait1.png", {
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
    form2.append("kind", "portrait");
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
    expect(after2.images.find((i) => i.label === "定妆照 1")?.isDefault).toBe(
      false
    );
  });

  it("restores a replaced character avatar by existing assetId", async () => {
    const cRes = await app.request("/api/characters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "头像撤销测试" }),
    });
    expect(cRes.status).toBe(201);
    const char = (await cRes.json()) as { id: string };

    const uploadAvatar = (name: string) => {
      const form = new FormData();
      form.append("kind", "avatar");
      form.append(
        "file",
        new File([new Uint8Array([137, 80, 78, 71])], name, {
          type: "image/png",
        })
      );
      return app.request(`/api/characters/${char.id}/images`, {
        method: "POST",
        body: form,
      });
    };

    const res1 = await uploadAvatar("avatar1.png");
    expect(res1.status).toBe(201);
    const after1 = (await res1.json()) as {
      images: Array<{ id: string; kind: string; assetId: string; label: string }>;
    };
    const avatar1 = after1.images.find((i) => i.kind === "avatar");
    expect(avatar1).toBeTruthy();

    const res2 = await uploadAvatar("avatar2.png");
    expect(res2.status).toBe(201);
    const after2 = (await res2.json()) as {
      images: Array<{ id: string; kind: string; assetId: string; label: string }>;
    };
    const avatar2 = after2.images.find((i) => i.kind === "avatar");
    expect(avatar2?.assetId).not.toBe(avatar1?.assetId);

    const restoreForm = new FormData();
    restoreForm.append("kind", "avatar");
    restoreForm.append("assetId", avatar1!.assetId);
    restoreForm.append("label", avatar1!.label);
    const resRestore = await app.request(`/api/characters/${char.id}/images`, {
      method: "POST",
      body: restoreForm,
    });
    expect(resRestore.status).toBe(201);
    const afterRestore = (await resRestore.json()) as {
      images: Array<{ id: string; kind: string; assetId: string; label: string }>;
    };
    const restored = afterRestore.images.find((i) => i.kind === "avatar");
    expect(restored?.assetId).toBe(avatar1!.assetId);
    expect(afterRestore.images.filter((i) => i.kind === "avatar")).toHaveLength(
      1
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
    expect((await upload("real")).status).toBe(201);
    expect((await upload("real")).status).toBe(201);
    expect((await upload("real")).status).toBe(400);
    expect((await upload("bogus")).status).toBe(400);
    expect((await upload("outfit")).status).toBe(400);

    // Avatar replaces previous avatar (max 1)
    expect((await upload("avatar")).status).toBe(201);
    const av2 = await upload("avatar");
    expect(av2.status).toBe(201);

    expect((await upload("portrait")).status).toBe(201);
    const last = await upload("portrait");
    expect(last.status).toBe(201);
    const withAll = (await last.json()) as {
      images: Array<{ id: string; kind: string; label: string; isDefault: boolean }>;
    };
    expect(withAll.images.map((i) => i.kind)).toEqual([
      "real",
      "real",
      "real",
      "avatar",
      "portrait",
      "portrait",
    ]);
    expect(withAll.images[4].isDefault).toBe(true);
    expect(withAll.images[5].isDefault).toBe(false);
    expect(withAll.images[4].label).toBe("真人写实");
    expect(withAll.images[5].label).toBe("日系赛璐璐");

    // Gemini #xx placeholder labels from the extension also map to remaining styles
    const uploadLabeled = (label: string) => {
      const form = new FormData();
      form.append("kind", "portrait");
      form.append("label", label);
      form.append(
        "file",
        new File([new Uint8Array([137, 80, 78, 71])], "p.png", {
          type: "image/png",
        })
      );
      return app.request(`/api/characters/${char.id}/images`, {
        method: "POST",
        body: form,
      });
    };
    const p3 = (await (await uploadLabeled("Gemini #04")).json()) as {
      images: Array<{ kind: string; label: string }>;
    };
    expect(p3.images.filter((i) => i.kind === "portrait").at(-1)?.label).toBe("Q 版");
    const p4 = (await (await uploadLabeled("Gemini #05")).json()) as {
      images: Array<{ kind: string; label: string }>;
    };
    expect(p4.images.filter((i) => i.kind === "portrait").at(-1)?.label).toBe(
      "3D 皮克斯"
    );
    const p5 = (await (await uploadLabeled("Gemini #06")).json()) as {
      images: Array<{ kind: string; label: string }>;
    };
    expect(p5.images.filter((i) => i.kind === "portrait").at(-1)?.label).toBe(
      "Gemini #06"
    );

    // Multi-prompt batch save for portrait
    const savePromptsRes = await app.request(
      `/api/characters/${char.id}/prompts`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "portrait",
          items: [
            { key: "portrait_1", label: "定妆照 1", prompt: "Live2D 设定稿" },
            { key: "portrait_2", label: "定妆照 2", prompt: "水彩插画风" },
          ],
        }),
      }
    );
    expect(savePromptsRes.status).toBe(200);
    const withPrompts = (await savePromptsRes.json()) as {
      geminiPrompts: { items: Array<{ key: string; kind: string; prompt: string }> };
    };
    expect(
      withPrompts.geminiPrompts.items.filter((i) => i.kind === "portrait")
    ).toHaveLength(2);

    // Moving a portrait image into "real" is blocked while 3 already exist.
    const portrait = withAll.images[4];
    const patchRes = await app.request(
      `/api/characters/${char.id}/images/${portrait.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "real" }),
      }
    );
    expect(patchRes.status).toBe(400);

    // Single-slot replacement via replaceImageId works even when 3 real photos exist,
    // replacing only that image and preserving the other 2 real photos.
    const existingReal = withAll.images.filter((i) => i.kind === "real");
    expect(existingReal).toHaveLength(3);
    const replaceRealForm = new FormData();
    replaceRealForm.append("kind", "real");
    replaceRealForm.append("replaceImageId", existingReal[1].id);
    replaceRealForm.append("label", "四分之三侧面生活照");
    replaceRealForm.append(
      "file",
      new File([new Uint8Array([137, 80, 78, 71])], "real-replaced.png", {
        type: "image/png",
      })
    );
    const replaceRealRes = await app.request(`/api/characters/${char.id}/images`, {
      method: "POST",
      body: replaceRealForm,
    });
    expect(replaceRealRes.status).toBe(201);
    const afterReplace = (await replaceRealRes.json()) as {
      images: Array<{ id: string; kind: string; label: string }>;
    };
    const realsAfter = afterReplace.images.filter((i) => i.kind === "real");
    expect(realsAfter).toHaveLength(3);
    expect(realsAfter.map((i) => i.id)).toContain(existingReal[0].id);
    expect(realsAfter.map((i) => i.id)).toContain(existingReal[2].id);
    expect(realsAfter.map((i) => i.id)).not.toContain(existingReal[1].id);
    expect(realsAfter.some((i) => i.label === "四分之三侧面生活照")).toBe(true);
  });

  it("generates and persists Gemini prompts for avatar and portrait via DeepSeek", async () => {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    try {
      const cRes = await app.request("/api/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "林深",
          summary: "冷静的年轻男侦探",
          description: "冷静沉着，短黑发",
        }),
      });
      expect(cRes.status).toBe(201);
      const char = (await cRes.json()) as { id: string };

      // 1. Missing key returns 503
      process.env.DEEPSEEK_API_KEY = "";
      const noKeyRes = await app.request(
        `/api/characters/${char.id}/generate-prompts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target: "portrait", hint: "电影感写实" }),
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
                      prompt:
                        "Q-style Live2D character design sheet of Lin Shen in charcoal trench coat.",
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }) as typeof fetch,
      });

      const genPortraitRes = await mockedApp.request(
        `/api/characters/${char.id}/generate-prompts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target: "portrait", hint: "日系 Q 版" }),
        }
      );
      expect(genPortraitRes.status).toBe(200);

      const genAvatarRes = await mockedApp.request(
        `/api/characters/${char.id}/generate-prompts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target: "avatar", hint: "软萌头像" }),
        }
      );
      expect(genAvatarRes.status).toBe(200);
      const updated = (await genAvatarRes.json()) as {
        geminiPrompts: {
          items: Array<{ key: string; kind: string; prompt: string }>;
          language: string;
          hint: string;
        } | null;
      };
      expect(updated.geminiPrompts?.items.map((i) => i.key)).toEqual([
        "portrait",
        "avatar",
      ]);

      // Manually edited prompts are saved without calling AI
      const saveAvatarRes = await mockedApp.request(
        `/api/characters/${char.id}/prompts/avatar`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "手改后的头像 prompt" }),
        }
      );
      expect(saveAvatarRes.status).toBe(200);

      // Verify persistence on GET
      const getRes = await mockedApp.request(`/api/characters/${char.id}`);
      expect(getRes.status).toBe(200);
      const fetched = (await getRes.json()) as typeof updated;
      expect(fetched.geminiPrompts?.items.map((i) => [i.key, i.prompt])).toEqual([
        ["portrait", updated.geminiPrompts!.items[0].prompt],
        ["avatar", "手改后的头像 prompt"],
      ]);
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
        createdShots: Array<{
          id: string;
          sortOrder: number;
          name: string;
          imagePrompt: string;
          prompt: string;
          mode: string;
        }>;
        keptShotIds: string[];
        removedShotIds: string[];
        episode: {
          shots: Array<{ id: string; sortOrder: number; imagePrompt: string; mode: string }>;
          canvas: {
            nodes: Array<{ id: string; type: string; data: Record<string, unknown>; position: { x: number; y: number } }>;
            edges: Array<{ source: string; target: string }>;
          };
          storyboard: {
            story: string;
            durationSec: number;
            modeStrategy?: string;
            shots: unknown[];
          } | null;
        };
      };
      // Generate immediately creates shots and wires canvas nodes/edges (single source of truth)
      expect(generated.createdShots).toHaveLength(2);
      expect(generated.episode.shots).toHaveLength(2);
      expect(generated.episode.storyboard?.modeStrategy).toBe("i2v");
      expect(generated.episode.storyboard?.shots).toEqual([]);
      expect(generated.createdShots[0].mode).toBe("i2v");
      expect(generated.createdShots[1].mode).toBe("i2v");
      expect(generated.createdShots[0].imagePrompt).toBeTruthy();
      expect(
        generated.episode.canvas.nodes.filter((n) => n.type === "shot")
      ).toHaveLength(2);
      const charNodes = generated.episode.canvas.nodes.filter(
        (n) => n.type === "character"
      );
      expect(charNodes).toHaveLength(1);
      expect(charNodes[0].data.characterId).toBe(char.id);

      // 3. Reordering shots updates sortOrder without mutating canvas
      const reversedIds = generated.episode.shots.map((s) => s.id).reverse();
      const reorderRes = await mockedApp.request("/api/shots/order", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ episodeId: epId, shotIds: reversedIds }),
      });
      expect(reorderRes.status).toBe(200);
      const reordered = (await reorderRes.json()) as Array<{ id: string; sortOrder: number }>;
      expect(reordered.map((s) => s.id)).toEqual(reversedIds);

      // 4. Regenerating storyboard keeps shots that already have a generated video
      const keptId = generated.createdShots[0].id;
      dbCtx.sqlite!
        .query(
          "insert into generations (id, shot_id, status, params_snapshot_json, created_at) values (?, ?, 'done', '{}', ?)"
        )
        .run("gen_keep_1", keptId, new Date().toISOString());

      const regenRes = await mockedApp.request(
        `/api/episodes/${epId}/storyboard/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            story: "雨夜小橘在公交站偶遇流浪猫 v2",
            durationSec: 10,
            shotCount: 2,
            characterIds: [char.id],
            styleHint: "吉卜力暖色",
          }),
        }
      );
      expect(regenRes.status).toBe(200);
      const regened = (await regenRes.json()) as typeof generated;
      expect(regened.keptShotIds).toEqual([keptId]);
      expect(regened.removedShotIds).toHaveLength(1);
      expect(regened.createdShots).toHaveLength(2);
      const regenedIds = regened.episode.shots.map((s) => s.id);
      expect(regenedIds).toContain(keptId);
      expect(regenedIds).toHaveLength(3);
      expect(
        regened.episode.canvas.nodes.filter((n) => n.type === "shot")
      ).toHaveLength(3);
    } finally {
      if (prevKey === undefined) {
        delete process.env.DEEPSEEK_API_KEY;
      } else {
        process.env.DEEPSEEK_API_KEY = prevKey;
      }
    }
  });

  it("sets CORS headers for extension origins and appends canvas images neatly", async () => {
    const corsRes = await app.request("/api/health", {
      headers: { Origin: "chrome-extension://abcdefghijklmnop" },
    });
    expect(corsRes.status).toBe(200);
    expect(corsRes.headers.get("access-control-allow-origin")).toBe(
      "chrome-extension://abcdefghijklmnop"
    );

    const created = (await (
      await app.request("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Canvas Image Push" }),
      })
    ).json()) as { episodes: Array<{ id: string }> };
    const epId = created.episodes[0].id;

    // Seed an existing shot node so appended images start below it
    await app.request(`/api/episodes/${epId}/canvas`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodes: [{ id: "sht_1", type: "shot", position: { x: 100, y: 120 }, data: {} }],
        edges: [],
      }),
    });

    const upload = async (name: string, label: string) => {
      const form = new FormData();
      form.append("file", new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" }));
      form.append("label", label);
      const res = await app.request(`/api/episodes/${epId}/canvas/images`, {
        method: "POST",
        body: form,
      });
      expect(res.status).toBe(201);
      return (await res.json()) as {
        asset: { id: string; url: string };
        node: { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> };
      };
    };

    const first = await upload("01.png", "Gemini #01");
    const second = await upload("02.png", "Gemini #02");

    expect(first.node.type).toBe("image");
    expect(first.node.position).toEqual({ x: 80, y: 380 });
    expect(second.node.position).toEqual({ x: 320, y: 380 });
    expect(first.node.data.assetId).toBe(first.asset.id);
    expect(first.node.data.label).toBe("Gemini #01");

    // Also test binding directly to a canvas ShotNode
    await app.request(`/api/episodes/${epId}/canvas`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodes: [{ id: "n_sht_1", type: "shot", position: { x: 400, y: 120 }, data: { shotId: "sht_1" } }],
        edges: [],
      }),
    });

    const shotForm = new FormData();
    shotForm.append("file", new File([new Uint8Array([137, 80, 78, 71])], "shot1.png", { type: "image/png" }));
    shotForm.append("shotId", "sht_1");
    const shotRes = await app.request(`/api/episodes/${epId}/canvas/images`, {
      method: "POST",
      body: shotForm,
    });
    expect(shotRes.status).toBe(201);
    const shotBody = (await shotRes.json()) as {
      asset: { id: string; url: string };
      canvasUpdated: boolean;
    };
    expect(shotBody.canvasUpdated).toBe(true);

    const epAfter = (await (await app.request(`/api/episodes/${epId}`)).json()) as {
      canvas: { nodes: Array<{ type: string; data: Record<string, unknown> }>; edges: Array<{ target: string }> };
    };
    expect(epAfter.canvas.nodes.some((n) => n.type === "image" && n.data.assetId === shotBody.asset.id)).toBe(true);
    expect(epAfter.canvas.edges.some((e) => e.target === "n_sht_1")).toBe(true);
  });
});
