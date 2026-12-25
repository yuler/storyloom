import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createApp } from "../app";
import { createDb, type DbContext } from "./index";
import { backfillProjectCast } from "./backfillProjectCast";
import { episodes, projects } from "./schema";

let tmpDir: string;
let dbCtx: DbContext;
let app: ReturnType<typeof createApp>;
const prevHome = process.env.STORYLOOM_HOME;
const JSON_HEADERS = { "Content-Type": "application/json" };

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-cast-test-"));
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

describe("Project cast endpoints & backfill", () => {
  it("creates character with projectId and links it automatically", async () => {
    const project = (await (
      await app.request("/api/projects", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "Auto Link Project" }),
      })
    ).json()) as { id: string; cast: Array<{ characterId: string }> };
    expect(project.cast).toEqual([]);

    const ch = (await (
      await app.request("/api/characters", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "林晓", projectId: project.id }),
      })
    ).json()) as { id: string; name: string };
    expect(ch.name).toBe("林晓");

    const updated = (await (
      await app.request(`/api/projects/${project.id}`)
    ).json()) as { cast: Array<{ characterId: string }> };
    expect(updated.cast.map((m) => m.characterId)).toEqual([ch.id]);
  });

  it("adds and removes cast members without deleting global character", async () => {
    const project = (await (
      await app.request("/api/projects", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "Cast Manage Project" }),
      })
    ).json()) as { id: string };
    const ch = (await (
      await app.request("/api/characters", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "阿强" }),
      })
    ).json()) as { id: string };

    const added = (await (
      await app.request(`/api/projects/${project.id}/cast`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ characterId: ch.id }),
      })
    ).json()) as { cast: Array<{ characterId: string }> };
    expect(added.cast.map((m) => m.characterId)).toEqual([ch.id]);

    const removed = (await (
      await app.request(`/api/projects/${project.id}/cast/${ch.id}`, {
        method: "DELETE",
      })
    ).json()) as { cast: Array<{ characterId: string }> };
    expect(removed.cast).toEqual([]);

    // Character still exists in global library
    const stillThere = await app.request(`/api/characters/${ch.id}`);
    expect(stillThere.status).toBe(200);

    // Re-add then permanently delete global character -> cleaned from project cast
    await app.request(`/api/projects/${project.id}/cast`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ characterId: ch.id }),
    });
    const del = await app.request(`/api/characters/${ch.id}`, {
      method: "DELETE",
    });
    expect(del.status).toBe(200);

    const afterDel = (await (
      await app.request(`/api/projects/${project.id}`)
    ).json()) as { cast: Array<{ characterId: string }> };
    expect(afterDel.cast).toEqual([]);
  });

  it("backfills project.cast from legacy episode storyboard and canvas references", async () => {
    const project = (await (
      await app.request("/api/projects", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "Legacy Project" }),
      })
    ).json()) as { id: string; episodes: Array<{ id: string }> };

    const c1 = (await (
      await app.request("/api/characters", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "旧分镜角色" }),
      })
    ).json()) as { id: string };
    const c2 = (await (
      await app.request("/api/characters", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "旧画布角色" }),
      })
    ).json()) as { id: string };

    // Simulate legacy episode data without project.cast
    await dbCtx.db
      .update(episodes)
      .set({
        storyboardJson: JSON.stringify({
          story: "legacy",
          characterIds: [c1.id, "chr_deleted_ghost"],
        }),
        canvasJson: JSON.stringify({
          nodes: [
            { id: "n1", type: "character", data: { characterId: c2.id } },
          ],
          edges: [],
        }),
      })
      .where(eq(episodes.id, project.episodes[0]!.id));

    await dbCtx.db
      .update(projects)
      .set({ castJson: "[]" })
      .where(eq(projects.id, project.id));

    await backfillProjectCast(dbCtx.db);
    // Run twice to verify idempotency
    await backfillProjectCast(dbCtx.db);

    const after = (await (
      await app.request(`/api/projects/${project.id}`)
    ).json()) as { cast: Array<{ characterId: string }> };
    expect(after.cast.map((m) => m.characterId)).toEqual([c1.id, c2.id]);
  });
});
