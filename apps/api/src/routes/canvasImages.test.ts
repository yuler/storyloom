import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";
import { episodes } from "../db/schema";

let tmpDir: string;
let dbCtx: DbContext;
let app: ReturnType<typeof createApp>;
const prevHome = process.env.STORYLOOM_HOME;

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-canvas-images-"));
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

const json = { "Content-Type": "application/json" };

async function createEpisodeWithShot() {
  const created = (await (
    await app.request("/api/projects", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: "Canvas Shot Remap" }),
    })
  ).json()) as { episodes: Array<{ id: string }> };
  const epId = created.episodes[0]!.id;

  const shot = (await (
    await app.request("/api/shots", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        episodeId: epId,
        name: "镜 1：盥洗角全景",
        prompt: "slow pan",
        mode: "i2v",
      }),
    })
  ).json()) as { id: string };

  return { epId, shotId: shot.id };
}

describe("canvas image upload with stale shot nodes", () => {
  it("binds a plugin upload when the canvas still points at replaced shot IDs", async () => {
    const { epId, shotId } = await createEpisodeWithShot();

    await app.request(`/api/episodes/${epId}/canvas`, {
      method: "PUT",
      headers: json,
      body: JSON.stringify({
        nodes: [
          {
            id: "n_shot_stale",
            type: "shot",
            position: { x: 1140, y: 80 },
            data: { shotId: "sht_deleted_old" },
          },
          {
            id: "n_img_ph",
            type: "image",
            position: { x: 820, y: 80 },
            data: { label: "镜 1 首帧：镜 1" },
          },
        ],
        edges: [
          {
            id: "e_ph",
            source: "n_img_ph",
            target: "n_shot_stale",
            data: { frameRole: "first" },
          },
        ],
      }),
    });

    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array([137, 80, 78, 71])], "shot1.png", { type: "image/png" })
    );
    form.append("label", "Gemini #01");
    form.append("shotId", shotId);

    const res = await app.request(`/api/episodes/${epId}/canvas/images`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      asset: { id: string };
      canvasUpdated: boolean;
    };
    expect(body.canvasUpdated).toBe(true);

    const episode = (await (await app.request(`/api/episodes/${epId}`)).json()) as {
      canvas: {
        nodes: Array<{ id: string; type: string; data: Record<string, unknown> }>;
        edges: Array<{ source: string; target: string }>;
      };
    };
    const shotNode = episode.canvas.nodes.find((n) => n.id === "n_shot_stale");
    expect(shotNode?.data.shotId).toBe(shotId);
    expect(
      episode.canvas.nodes.some(
        (n) => n.type === "image" && n.data.assetId === body.asset.id
      )
    ).toBe(true);
    expect(episode.canvas.edges.some((e) => e.target === "n_shot_stale")).toBe(true);
  });

  it("rewrites stale canvas shot IDs when the episode is loaded", async () => {
    const { epId, shotId } = await createEpisodeWithShot();
    await dbCtx.db
      .update(episodes)
      .set({
        canvasJson: JSON.stringify({
          nodes: [
            {
              id: "n_shot_stale",
              type: "shot",
              position: { x: 400, y: 120 },
              data: { shotId: "sht_deleted_old" },
            },
          ],
          edges: [],
        }),
      })
      .where(eq(episodes.id, epId));

    const episode = (await (await app.request(`/api/episodes/${epId}`)).json()) as {
      canvas: { nodes: Array<{ type: string; data: Record<string, unknown> }> };
    };
    expect(
      episode.canvas.nodes.find((n) => n.type === "shot")?.data.shotId
    ).toBe(shotId);
  });

  it("rewrites stale canvas shot IDs on save so later uploads can find the shot", async () => {
    const { epId, shotId } = await createEpisodeWithShot();

    const saveRes = await app.request(`/api/episodes/${epId}/canvas`, {
      method: "PUT",
      headers: json,
      body: JSON.stringify({
        nodes: [
          {
            id: "n_shot_stale",
            type: "shot",
            position: { x: 400, y: 120 },
            data: { shotId: "sht_deleted_old" },
          },
        ],
        edges: [],
      }),
    });
    expect(saveRes.status).toBe(200);

    const episode = (await (await app.request(`/api/episodes/${epId}`)).json()) as {
      canvas: { nodes: Array<{ type: string; data: Record<string, unknown> }> };
    };
    expect(
      episode.canvas.nodes.find((n) => n.type === "shot")?.data.shotId
    ).toBe(shotId);
  });
});
