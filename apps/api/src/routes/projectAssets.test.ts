import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../app";
import { createDb } from "../db";

describe("Project Assets API", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  async function setup() {
    const dir = mkdtempSync(path.join(os.tmpdir(), "storyloom-pas-"));
    dirs.push(dir);
    process.env.STORYLOOM_DATA_DIR = dir;
    const { db } = await createDb(path.join(dir, "db.sqlite"));
    const app = createApp(db);
    return { app };
  }

  test("CRUD project assets, upload multiple image versions, switch default, and filter by episode", async () => {
    const { app } = await setup();

    const prjRes = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "测试项目" }),
    });
    expect(prjRes.status).toBe(201);
    const prj = (await prjRes.json()) as {
      id: string;
      episodes: Array<{ id: string }>;
    };
    const epId = prj.episodes[0]!.id;

    // Create two project assets
    const a1Res = await app.request(`/api/projects/${prj.id}/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "scene",
        name: "客厅",
        description: "暖色调客厅",
        imagePrompt: "暖色调客厅空镜",
      }),
    });
    expect(a1Res.status).toBe(201);
    const a1 = (await a1Res.json()) as { id: string; kind: string; name: string };
    expect(a1.kind).toBe("scene");

    const a2Res = await app.request(`/api/projects/${prj.id}/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "prop",
        name: "复古手机",
        description: "银色翻盖手机",
      }),
    });
    expect(a2Res.status).toBe(201);
    const a2 = (await a2Res.json()) as { id: string };

    // Upload two image versions to a1; second becomes default
    const form1 = new FormData();
    form1.append("file", new File([new Uint8Array([1, 2, 3])], "v1.png", { type: "image/png" }));
    form1.append("label", "版本 1");
    const img1Res = await app.request(`/api/project-assets/${a1.id}/images`, {
      method: "POST",
      body: form1,
    });
    expect(img1Res.status).toBe(201);
    const img1 = (await img1Res.json()) as { id: string; isDefault: boolean };
    expect(img1.isDefault).toBe(true);

    const form2 = new FormData();
    form2.append("file", new File([new Uint8Array([4, 5, 6])], "v2.png", { type: "image/png" }));
    form2.append("label", "版本 2");
    const img2Res = await app.request(`/api/project-assets/${a1.id}/images`, {
      method: "POST",
      body: form2,
    });
    expect(img2Res.status).toBe(201);
    const img2 = (await img2Res.json()) as { id: string; isDefault: boolean };
    expect(img2.isDefault).toBe(true);

    // Switch default back to img1
    const switchRes = await app.request(
      `/api/project-assets/${a1.id}/images/${img1.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      }
    );
    expect(switchRes.status).toBe(200);

    // Bind only a2 to episode storyboard and filter by episode + missingFirst
    await app.request(`/api/episodes/${epId}/storyboard`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        story: "测试",
        modeStrategy: "i2v",
        characterIds: [],
        characterImageMap: {},
        projectAssetIds: [a2.id],
        styleHint: "",
        shots: [],
        updatedAt: new Date().toISOString(),
      }),
    });

    const epAssetsRes = await app.request(
      `/api/projects/${prj.id}/assets?episodeId=${epId}`
    );
    expect(epAssetsRes.status).toBe(200);
    const epAssets = (await epAssetsRes.json()) as Array<{ id: string }>;
    expect(epAssets.map((x) => x.id)).toEqual([a2.id]);

    const missingFirstRes = await app.request(
      `/api/projects/${prj.id}/assets?missingFirst=true`
    );
    const missingFirst = (await missingFirstRes.json()) as Array<{ id: string }>;
    expect(missingFirst.map((x) => x.id)).toEqual([a2.id, a1.id]);
  });
});
