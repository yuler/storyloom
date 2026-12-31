import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";
import { migrateEpisodeScenes } from "../db/migrateScenes";
import { episodes, scenes, shots } from "../db/schema";
import { eq } from "drizzle-orm";

const tempDirs: string[] = [];
const dbContexts: DbContext[] = [];

async function setup(fetchImpl?: typeof fetch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storyloom-scenes-"));
  tempDirs.push(dir);
  const dbPath = path.join(dir, "db.sqlite");
  const ctx = await createDb(dbPath);
  dbContexts.push(ctx);
  const app = createApp(ctx.db, { fetchImpl });
  return { app, db: ctx.db };
}

afterEach(() => {
  while (dbContexts.length > 0) dbContexts.pop()?.close();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function mockTextModelFetch(payload: unknown): typeof fetch {
  return (async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(payload) } }],
        usage: { prompt_tokens: 100, completion_tokens: 200 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )) as unknown as typeof fetch;
}

describe("Scenes API & two-stage AI scene planning", () => {
  test("creates default Scene 1 on episode creation, supports CRUD/reorder, and blocks deleting last scene", async () => {
    const { app } = await setup();

    const projRes = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "真人短剧测试" }),
    });
    expect(projRes.status).toBe(201);
    const proj = (await projRes.json()) as {
      id: string;
      episodes: Array<{ id: string }>;
    };
    const epId = proj.episodes[0].id;

    // GET episode returns default Scene 1
    const epRes = await app.request(`/api/episodes/${epId}`);
    expect(epRes.status).toBe(200);
    const ep = (await epRes.json()) as {
      id: string;
      scenes: Array<{ id: string; title: string; sortOrder: number }>;
    };
    expect(ep.scenes.length).toBe(1);
    expect(ep.scenes[0].title).toBe("第 1 场");
    const scene1Id = ep.scenes[0].id;

    // Cannot delete last remaining scene
    const delLastRes = await app.request(`/api/scenes/${scene1Id}`, {
      method: "DELETE",
    });
    expect(delLastRes.status).toBe(400);

    // Create Scene 2
    const createRes = await app.request("/api/scenes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        episodeId: epId,
        title: "第 2 场 · 走廊对峙",
        location: "写字楼走廊 · 夜",
        summary: "林晓追出会议室拦住陈总。",
        targetDurationSec: 90,
      }),
    });
    expect(createRes.status).toBe(201);
    const scene2 = (await createRes.json()) as { id: string; title: string };
    expect(scene2.title).toBe("第 2 场 · 走廊对峙");

    // Reorder scenes
    const reorderRes = await app.request("/api/scenes/order", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ episodeId: epId, sceneIds: [scene2.id, scene1Id] }),
    });
    expect(reorderRes.status).toBe(200);
    const reordered = (await reorderRes.json()) as Array<{ id: string }>;
    expect(reordered.map((s) => s.id)).toEqual([scene2.id, scene1Id]);

    // Create shot inside Scene 2 & filter by sceneId
    const shotRes = await app.request("/api/shots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        episodeId: epId,
        sceneId: scene2.id,
        name: "镜 1：追出走廊",
      }),
    });
    expect(shotRes.status).toBe(201);
    const createdShot = (await shotRes.json()) as { id: string; sceneId: string };
    expect(createdShot.sceneId).toBe(scene2.id);

    const listShotsRes = await app.request(`/api/shots?sceneId=${scene2.id}`);
    expect(listShotsRes.status).toBe(200);
    const listedShots = (await listShotsRes.json()) as Array<{ id: string }>;
    expect(listedShots.map((s) => s.id)).toEqual([createdShot.id]);

    // Delete Scene 1 succeeds now that 2 scenes exist
    const delRes = await app.request(`/api/scenes/${scene1Id}`, {
      method: "DELETE",
    });
    expect(delRes.status).toBe(200);
  });

  test("enqueues shots scoped to a single scene via sceneId", async () => {
    const { app } = await setup();

    const projRes = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "分场入队测试" }),
    });
    const proj = (await projRes.json()) as {
      episodes: Array<{ id: string }>;
    };
    const epId = proj.episodes[0].id;
    const epRes = await app.request(`/api/episodes/${epId}`);
    const ep = (await epRes.json()) as { scenes: Array<{ id: string }> };
    const scene1Id = ep.scenes[0].id;

    const s2Res = await app.request("/api/scenes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ episodeId: epId, title: "第 2 场" }),
    });
    const scene2 = (await s2Res.json()) as { id: string };

    const sh1 = (await (
      await app.request("/api/shots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          episodeId: epId,
          sceneId: scene1Id,
          name: "场1镜1",
          mode: "t2v",
          prompt: "Scene 1 test shot",
        }),
      })
    ).json()) as { id: string };

    const sh2 = (await (
      await app.request("/api/shots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          episodeId: epId,
          sceneId: scene2.id,
          name: "场2镜1",
          mode: "t2v",
          prompt: "Scene 2 test shot",
        }),
      })
    ).json()) as { id: string };

    const enqRes = await app.request("/api/queue/enqueue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sceneId: scene2.id }),
    });
    expect(enqRes.status).toBe(200);
    const enq = (await enqRes.json()) as {
      queued: Array<{ shotId: string }>;
    };
    expect(enq.queued.map((q) => q.shotId)).toEqual([sh2.id]);
    expect(enq.queued.map((q) => q.shotId)).not.toContain(sh1.id);
  });

  test("auto-populates 9:16 defaults and live-action style prefix for live_action_vertical preset", async () => {
    const { app } = await setup();

    const projRes = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "竖屏微短剧预设测试",
        productionPreset: "live_action_vertical",
      }),
    });
    expect(projRes.status).toBe(201);
    const proj = (await projRes.json()) as {
      productionPreset: string;
      stylePrefix: string;
      defaults: { width?: number; height?: number };
    };
    expect(proj.productionPreset).toBe("live_action_vertical");
    expect(proj.defaults.width).toBe(544);
    expect(proj.defaults.height).toBe(960);
    expect(proj.stylePrefix).toContain("9:16");
  });

  test("idempotently migrates legacy episodes with no scenes and orphan shots", async () => {
    const { app, db } = await setup();

    const projRes = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "老项目迁移" }),
    });
    const proj = (await projRes.json()) as {
      episodes: Array<{ id: string }>;
    };
    const epId = proj.episodes[0].id;

    // Simulate legacy state: wipe scenes, insert shot with sceneId=null
    await db.delete(scenes).where(eq(scenes.episodeId, epId));
    await db
      .update(episodes)
      .set({
        canvasJson: JSON.stringify({
          nodes: [{ id: "n1", type: "shot", position: { x: 0, y: 0 }, data: { shotId: "sht_legacy" } }],
          edges: [],
        }),
      })
      .where(eq(episodes.id, epId));
    const now = new Date().toISOString();
    await db.insert(shots).values({
      id: "sht_legacy",
      episodeId: epId,
      sceneId: null,
      sortOrder: 0,
      name: "老分镜",
      createdAt: now,
      updatedAt: now,
    });

    await migrateEpisodeScenes(db);
    await migrateEpisodeScenes(db); // idempotent second call

    const migratedScenes = await db
      .select()
      .from(scenes)
      .where(eq(scenes.episodeId, epId));
    expect(migratedScenes.length).toBe(1);
    expect(migratedScenes[0].canvasJson).toContain("sht_legacy");

    const legacyShot = await db.query.shots.findFirst({
      where: eq(shots.id, "sht_legacy"),
    });
    expect(legacyShot?.sceneId).toBe(migratedScenes[0].id);
  });

  test("runs two-stage AI scene planning and per-scene storyboard generation", async () => {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    const prevProvider = process.env.TEXT_MODEL_PROVIDER;
    process.env.DEEPSEEK_API_KEY = "test-key";
    process.env.TEXT_MODEL_PROVIDER = "deepseek";

    try {
      let callCount = 0;
      const customFetch = (async () => {
        callCount += 1;
        if (callCount === 1) {
          // Stage 1: plan-scenes
          return mockTextModelFetch({
            newProjectAssets: [
              {
                kind: "scene",
                name: "高层会议室",
                description: "落地窗夜景现代会议室",
                imagePrompt: "Modern glass conference room at night, 9:16 vertical",
              },
            ],
            scenes: [
              {
                title: "第 1 场 · 会议室摊牌",
                location: "高层会议室 · 夜",
                targetDurationSec: 90,
                summary: "林晓拿出证据当众揭穿陈总挪用公款。",
                projectAssetNames: ["高层会议室"],
                transitionOut: "none",
              },
              {
                title: "第 2 场 · 电梯反转",
                location: "电梯厅 · 夜",
                targetDurationSec: 75,
                summary: "林晓刚进电梯接到匿名警告电话。",
                transitionOut: "fade_black",
              },
            ],
          })("" as unknown as Request);
        }
        // Stage 2: scene storyboard generate
        return mockTextModelFetch({
          newProjectAssets: [],
          shots: [
            {
              title: "拍桌亮证据",
              durationSec: 6,
              mode: "i2v",
              imagePrompt: "Vertical 9:16 close-up of a woman slamming a folder on a glass table",
              videoPrompt:
                "Close-up, handheld push-in. She slams the folder onto the table and glares forward. 林晓 (S1) says coldly: <d>[Chinese] 看看这份流水，你还有什么好说的？</d> SFX: heavy paper slap on glass table, quiet air conditioning hum.",
              subtitle: "看看这份流水，你还有什么好说的？",
            },
          ],
        })("" as unknown as Request);
      }) as unknown as typeof fetch;

      const { app } = await setup(customFetch);

      const projRes = await app.request("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "十分钟真人剧" }),
      });
      const proj = (await projRes.json()) as {
        episodes: Array<{ id: string }>;
      };
      const epId = proj.episodes[0].id;

      // Stage 1: plan-scenes replaces empty default scene 1
      const planRes = await app.request(`/api/episodes/${epId}/plan-scenes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          story: "林晓在深夜会议室揭穿陈总后，在电梯接到神秘警告电话。",
          totalDurationSec: 600,
          sceneCount: 2,
        }),
      });
      expect(planRes.status).toBe(200);
      const planData = (await planRes.json()) as {
        scenes: Array<{ id: string; title: string; projectAssetIds: string[] }>;
        newProjectAssets: Array<{ id: string; name: string }>;
      };
      expect(planData.scenes.length).toBe(2);
      expect(planData.scenes[0].title).toBe("第 1 场 · 会议室摊牌");
      expect(planData.newProjectAssets.length).toBe(1);
      expect(planData.scenes[0].projectAssetIds).toContain(
        planData.newProjectAssets[0].id
      );

      // Stage 2: generate storyboard for Scene 1
      const genRes = await app.request(
        `/api/scenes/${planData.scenes[0].id}/storyboard/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modeStrategy: "i2v" }),
        }
      );
      expect(genRes.status).toBe(200);
      const genData = (await genRes.json()) as {
        scene: { id: string; canvas: { nodes: unknown[] } };
        shots: Array<{ id: string; sceneId: string; name: string }>;
      };
      expect(genData.shots.length).toBe(1);
      expect(genData.shots[0].sceneId).toBe(planData.scenes[0].id);
      expect(genData.scene.canvas.nodes.length).toBeGreaterThan(0);
    } finally {
      if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = prevKey;
      if (prevProvider === undefined) delete process.env.TEXT_MODEL_PROVIDER;
      else process.env.TEXT_MODEL_PROVIDER = prevProvider;
    }
  });
});
