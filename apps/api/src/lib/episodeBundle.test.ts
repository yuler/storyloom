import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  EpisodeBundleManifestSchema,
  type ImportEpisodeBundleResult,
} from "@storyloom/shared";
import { strFromU8, unzipSync } from "fflate";
import { createApp } from "../app";
import { createDb, type DbContext } from "../db";

let tmpDirs: string[] = [];
const prevHome = process.env.STORYLOOM_HOME;

function makeWorkspace() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "storyloom-bundle-test-"));
  tmpDirs.push(dir);
  process.env.STORYLOOM_HOME = dir;
  const dbCtx: DbContext = createDb();
  const app = createApp(dbCtx.db);
  return { dir, dbCtx, app };
}

beforeEach(() => {
  tmpDirs = [];
});

afterEach(() => {
  if (prevHome === undefined) {
    delete process.env.STORYLOOM_HOME;
  } else {
    process.env.STORYLOOM_HOME = prevHome;
  }
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  tmpDirs = [];
});

async function uploadDummyPng(
  app: ReturnType<typeof createApp>,
  name: string,
  payload = "PNG-BYTES"
) {
  const form = new FormData();
  form.append(
    "file",
    new File([new TextEncoder().encode(payload)], name, { type: "image/png" })
  );
  const res = await app.request("/api/assets", { method: "POST", body: form });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; url: string };
}

describe("Episode bundle export & import", () => {
  it("exports zip without real photos or video versions, reuses existing characters, and creates missing ones in fresh workspace", async () => {
    const ws1 = makeWorkspace();
    const json = { "Content-Type": "application/json" };

    // 1. Create a character with outfit, portrait, and a private real photo
    const char = (await (
      await ws1.app.request("/api/characters", {
        method: "POST",
        headers: json,
        body: JSON.stringify({
          name: "小红",
          summary: "主角",
          description: "红衣少女",
        }),
      })
    ).json()) as { id: string };

    const afterOutfit = (await (
      await ws1.app.request(`/api/characters/${char.id}/outfits`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ name: "日常装", description: "红色卫衣" }),
      })
    ).json()) as { outfits: Array<{ id: string; name: string }> };
    const outfit = afterOutfit.outfits.find((o) => o.name === "日常装")!;
    expect(outfit).toBeDefined();

    const addCharImg = async (
      kind: "real" | "portrait" | "outfit",
      label: string,
      payload: string,
      outfitId?: string
    ) => {
      const form = new FormData();
      form.append(
        "file",
        new File([new TextEncoder().encode(payload)], `${kind}.png`, {
          type: "image/png",
        })
      );
      form.append("kind", kind);
      form.append("label", label);
      if (outfitId) form.append("outfitId", outfitId);
      const res = await ws1.app.request(`/api/characters/${char.id}/images`, {
        method: "POST",
        body: form,
      });
      expect(res.status).toBe(201);
      const updated = (await res.json()) as {
        images: Array<{ id: string; kind: string; label: string; assetId: string }>;
      };
      return updated.images.find((i) => i.kind === kind && i.label === label)!;
    };

    await addCharImg("real", "真人自拍", "SECRET-REAL-PHOTO");
    const portraitImg = await addCharImg("portrait", "定妆照", "PORTRAIT-DATA");
    await addCharImg("outfit", "卫衣照", "OUTFIT-DATA", outfit.id);

    // 2. Create project + episode + shot + storyboard + canvas
    const project = (await (
      await ws1.app.request("/api/projects", {
        method: "POST",
        headers: json,
        body: JSON.stringify({
          name: "测试项目",
          stylePrefix: "anime style,",
        }),
      })
    ).json()) as { id: string; episodes: Array<{ id: string; name: string }> };
    const epId = project.episodes[0].id;

    const shot = (await (
      await ws1.app.request("/api/shots", {
        method: "POST",
        headers: json,
        body: JSON.stringify({
          episodeId: epId,
          name: "镜 1",
          prompt: "小红走在阳光下",
          subtitle: "早上好",
          mode: "i2v",
        }),
      })
    ).json()) as { id: string };

    const sbAsset = await uploadDummyPng(ws1.app, "frame1.png", "SB-FRAME-1");
    const canvasAsset = await uploadDummyPng(
      ws1.app,
      "scene.png",
      "CANVAS-SCENE"
    );

    const sbRes = await ws1.app.request(`/api/episodes/${epId}/storyboard`, {
      method: "PUT",
      headers: json,
      body: JSON.stringify({
        story: "小红上学路上",
        durationSec: 15,
        characterIds: [char.id],
        characterImageMap: { [char.id]: portraitImg.id },
        styleHint: "清新日光",
        shots: [
          {
            id: "sbs_1",
            order: 1,
            title: "出门",
            durationSec: 5,
            mode: "i2v",
            characterIds: [char.id],
            imagePrompt: "女孩推开门",
            videoPrompt: "镜头推进",
            subtitle: "出发啦",
            imageAssetId: sbAsset.id,
            imageAssetUrl: sbAsset.url,
            syncedShotId: shot.id,
          },
        ],
        updatedAt: new Date().toISOString(),
      }),
    });
    expect(sbRes.status).toBe(200);

    const canvasRes = await ws1.app.request(`/api/episodes/${epId}/canvas`, {
      method: "PUT",
      headers: json,
      body: JSON.stringify({
        nodes: [
          {
            id: "n_char",
            type: "character",
            position: { x: 0, y: 0 },
            data: { characterId: char.id, imageIds: [portraitImg.id] },
          },
          {
            id: "n_img",
            type: "image",
            position: { x: 200, y: 0 },
            data: {
              assetId: canvasAsset.id,
              assetUrl: canvasAsset.url,
              label: "场景图",
            },
          },
          {
            id: "n_shot",
            type: "shot",
            position: { x: 400, y: 0 },
            data: { shotId: shot.id },
          },
          {
            id: "n_vid",
            type: "video",
            position: { x: 600, y: 0 },
            data: { label: "成片", activeVersionId: "gen_old_123" },
          },
        ],
        edges: [
          { id: "e1", source: "n_img", target: "n_shot" },
          { id: "e2", source: "n_shot", target: "n_vid" },
        ],
      }),
    });
    expect(canvasRes.status).toBe(200);

    // 3. Export bundle
    const exportRes = await ws1.app.request(`/api/episodes/${epId}/bundle`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get("content-type")).toBe("application/zip");
    const zipBytes = new Uint8Array(await exportRes.arrayBuffer());

    const files = unzipSync(zipBytes);
    expect(files["manifest.json"]).toBeDefined();
    expect(files["storyboard.md"]).toBeDefined();

    const md = strFromU8(files["storyboard.md"]);
    expect(md).toContain("# 第 1 集");
    expect(md).toContain("小红");
    expect(md).toContain("女孩推开门");

    const manifest = EpisodeBundleManifestSchema.parse(
      JSON.parse(strFromU8(files["manifest.json"]))
    );
    expect(manifest.characters).toHaveLength(1);
    // Real photo must be excluded; portrait + outfit included
    expect(manifest.characters[0].images.map((i) => i.kind).sort()).toEqual([
      "outfit",
      "portrait",
    ]);
    // Video node activeVersionId must be stripped
    const exportedVid = manifest.episode.canvas.nodes.find(
      (n) => n.type === "video"
    );
    expect(exportedVid?.data.activeVersionId).toBeUndefined();

    // 4. Import into SAME workspace -> should reuse existing character & deduplicate episode name
    const form1 = new FormData();
    form1.append(
      "file",
      new File([zipBytes], "ep1.zip", { type: "application/zip" })
    );
    const importSameRes = await ws1.app.request(
      `/api/projects/${project.id}/episodes/import-bundle`,
      { method: "POST", body: form1 }
    );
    expect(importSameRes.status).toBe(201);
    const importedSame = (await importSameRes.json()) as ImportEpisodeBundleResult;
    expect(importedSame.summary.episodeName).toBe("第 1 集 (导入)");
    expect(importedSame.summary.charactersReused).toEqual(["小红"]);
    expect(importedSame.summary.charactersCreated).toEqual([]);
    expect(importedSame.summary.shotsCreated).toBe(1);
    expect(importedSame.summary.assetsImported).toBe(2); // storyboard + canvas images only
    expect(importedSame.episode.id).not.toBe(epId);
    expect(importedSame.episode.shots[0].id).not.toBe(shot.id);

    // Verify storyboard image asset is remapped and fetchable
    const remappedSbAssetId =
      importedSame.episode.storyboard?.shots[0].imageAssetId;
    expect(remappedSbAssetId).toBeTruthy();
    expect(remappedSbAssetId).not.toBe(sbAsset.id);
    const fetchedAsset = await ws1.app.request(
      `/api/assets/${remappedSbAssetId}/file`
    );
    expect(fetchedAsset.status).toBe(200);
    expect(await fetchedAsset.text()).toBe("SB-FRAME-1");

    ws1.dbCtx.sqlite.close();

    // 5. Import into a FRESH workspace -> should create character, outfits, and images
    const ws2 = makeWorkspace();
    const proj2 = (await (
      await ws2.app.request("/api/projects", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ name: "新机器项目" }),
      })
    ).json()) as { id: string };

    const form2 = new FormData();
    form2.append(
      "file",
      new File([zipBytes], "ep1.zip", { type: "application/zip" })
    );
    const importFreshRes = await ws2.app.request(
      `/api/projects/${proj2.id}/episodes/import-bundle`,
      { method: "POST", body: form2 }
    );
    expect(importFreshRes.status).toBe(201);
    const importedFresh =
      (await importFreshRes.json()) as ImportEpisodeBundleResult;
    expect(importedFresh.summary.charactersCreated).toEqual(["小红"]);
    expect(importedFresh.summary.charactersReused).toEqual([]);
    expect(importedFresh.summary.assetsImported).toBe(4); // 2 char imgs + 1 sb + 1 canvas

    const charsInWs2 = (await (
      await ws2.app.request("/api/characters")
    ).json()) as Array<{
      id: string;
      name: string;
      outfits: Array<{ name: string }>;
      images: Array<{ kind: string }>;
    }>;
    expect(charsInWs2).toHaveLength(1);
    expect(charsInWs2[0].name).toBe("小红");
    expect(charsInWs2[0].outfits.map((o) => o.name)).toEqual(["日常装"]);
    expect(charsInWs2[0].images.map((i) => i.kind).sort()).toEqual([
      "outfit",
      "portrait",
    ]);

    // Canvas character node must point to the newly created character ID in ws2
    const importedCharNode = importedFresh.episode.canvas.nodes.find(
      (n) => n.type === "character"
    );
    expect(importedCharNode?.data.characterId).toBe(charsInWs2[0].id);

    // 6. Invalid zip returns 400
    const badForm = new FormData();
    badForm.append(
      "file",
      new File([new TextEncoder().encode("not a zip")], "bad.zip", {
        type: "application/zip",
      })
    );
    const badRes = await ws2.app.request(
      `/api/projects/${proj2.id}/episodes/import-bundle`,
      { method: "POST", body: badForm }
    );
    expect(badRes.status).toBe(400);

    ws2.dbCtx.sqlite.close();
  });
});
