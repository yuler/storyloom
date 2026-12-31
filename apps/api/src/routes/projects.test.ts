import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";

describe("PUT /api/projects/order", () => {
  const dirs: string[] = [];
  const dbs: DbContext[] = [];

  afterEach(() => {
    for (const ctx of dbs.splice(0)) ctx.close();
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("persists custom project ordering returned by GET /api/projects", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storyloom-proj-order-"));
    dirs.push(tmp);
    const ctx = await createDb(path.join(tmp, "db.sqlite"));
    dbs.push(ctx);
    const app = createApp(ctx.db);

    const createProj = async (name: string) => {
      const res = await app.request("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as { id: string; name: string; sortOrder: number };
    };

    const p1 = await createProj("项目 A");
    const p2 = await createProj("项目 B");
    const p3 = await createProj("项目 C");

    const reorderRes = await app.request("/api/projects/order", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [p3.id, p1.id, p2.id] }),
    });
    expect(reorderRes.status).toBe(200);

    const listRes = await app.request("/api/projects");
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as Array<{ id: string; sortOrder: number }>;
    expect(list.map((p) => p.id)).toEqual([p3.id, p1.id, p2.id]);
    expect(list.map((p) => p.sortOrder)).toEqual([0, 1, 2]);
  });

  it("persists and updates project description", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storyloom-proj-desc-"));
    dirs.push(tmp);
    const ctx = await createDb(path.join(tmp, "db.sqlite"));
    dbs.push(ctx);
    const app = createApp(ctx.db);

    const createRes = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "星际小酒馆",
        description: "发生在废弃空间站酒馆里的日常群像喜剧。",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      description: string;
    };
    expect(created.description).toBe("发生在废弃空间站酒馆里的日常群像喜剧。");

    const patchRes = await app.request(`/api/projects/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: "发生在近地轨道空间站酒馆里的轻松科幻群像剧。",
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { description: string };
    expect(patched.description).toBe(
      "发生在近地轨道空间站酒馆里的轻松科幻群像剧。"
    );

    const getRes = await app.request(`/api/projects/${created.id}`);
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as { description: string };
    expect(fetched.description).toBe(
      "发生在近地轨道空间站酒馆里的轻松科幻群像剧。"
    );
  });
});
