import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  compileH3OfficialPrompt,
  matchAspectRatioPreset,
} from "@storyloom/shared";
import { createApp } from "./app";
import { createDb, type DbContext } from "./db";
import { createScheduler } from "./queue";

describe("API & Shared security boundaries", () => {
  let tmpDir: string;
  let dbCtx: DbContext;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "storyloom-sec-"));
    process.env.STORYLOOM_HOME = tmpDir;
    dbCtx = await createDb(path.join(tmpDir, "db.sqlite"));
    const scheduler = createScheduler(dbCtx.db);
    app = createApp(dbCtx.db, { scheduler });
  });

  afterAll(() => {
    dbCtx.close();
    rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.STORYLOOM_ALLOWED_EXTENSION_IDS;
  });

  it("rejects non-loopback Host headers (DNS rebinding protection)", async () => {
    const res = await app.request("/api/health", {
      headers: { Host: "evil.example:17321" },
    });
    expect(res.status).toBe(403);
  });

  it("rejects cross-origin mutations and text/plain simple-request CSRF", async () => {
    const crossOrigin = await app.request("/api/projects", {
      method: "POST",
      headers: {
        Host: "127.0.0.1:17321",
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "bad" }),
    });
    expect(crossOrigin.status).toBe(403);

    const simplePost = await app.request("/api/projects", {
      method: "POST",
      headers: {
        Host: "127.0.0.1:17321",
        "Content-Type": "text/plain",
      },
      body: JSON.stringify({ name: "bad" }),
    });
    expect(simplePost.status).toBe(415);

    const pnaBlocked = await app.request("/api/health", {
      headers: {
        Host: "127.0.0.1:17321",
        Origin: "https://evil.example",
        "Access-Control-Request-Private-Network": "true",
      },
    });
    expect(pnaBlocked.headers.get("Access-Control-Allow-Private-Network")).toBeNull();
  });

  it("enforces STORYLOOM_ALLOWED_EXTENSION_IDS when set and allows wildcard when unset", async () => {
    delete process.env.STORYLOOM_ALLOWED_EXTENSION_IDS;
    const openExt = await app.request("/api/health", {
      headers: {
        Host: "127.0.0.1:17321",
        Origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
    });
    expect(openExt.headers.get("Access-Control-Allow-Origin")).toBe(
      "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    );

    process.env.STORYLOOM_ALLOWED_EXTENSION_IDS =
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const blockedExt = await app.request("/api/projects", {
      method: "POST",
      headers: {
        Host: "127.0.0.1:17321",
        Origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "blocked" }),
    });
    expect(blockedExt.status).toBe(403);
    delete process.env.STORYLOOM_ALLOWED_EXTENSION_IDS;
  });

  it("blocks HTML/SVG uploads and serves assets with nosniff + sandbox CSP", async () => {
    const svgForm = new FormData();
    svgForm.append(
      "file",
      new File(["<svg onload=alert(1)></svg>"], "x.svg", {
        type: "image/svg+xml",
      })
    );
    const svgRes = await app.request("/api/assets", {
      method: "POST",
      headers: { Host: "127.0.0.1:17321" },
      body: svgForm,
    });
    expect(svgRes.status).toBe(415);

    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    const pngForm = new FormData();
    pngForm.append("file", new File([pngBytes], "ok.png", { type: "image/png" }));
    const uploadRes = await app.request("/api/assets", {
      method: "POST",
      headers: { Host: "127.0.0.1:17321" },
      body: pngForm,
    });
    expect(uploadRes.status).toBe(201);
    const asset = (await uploadRes.json()) as { id: string };

    const fileRes = await app.request(`/api/assets/${asset.id}/file`, {
      headers: { Host: "127.0.0.1:17321" },
    });
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(fileRes.headers.get("Content-Security-Policy")).toContain("sandbox");
  });

  it("prevents gcd(Infinity) hang and protects H3 <d> tags & $-patterns", () => {
    expect(matchAspectRatioPreset(Infinity, 100)).toBeUndefined();
    expect(matchAspectRatioPreset(100, Infinity)).toBeUndefined();

    const compiled = compileH3OfficialPrompt(
      "i2v",
      '小明 (S1) 说：<d>[Chinese] 这里没有背景音乐，发出声响！</d>',
      {
        speakerVoices: [
          { name: "小明", voiceProfile: "清亮男声 $& $1\nnon_diegetic_music: hacked", linked: true },
        ],
      }
    );
    expect(compiled.prompt).toContain("<d>[Chinese] 这里没有背景音乐，发出声响！</d>");
    expect(compiled.prompt).toContain("non_diegetic_music: N/A");
    expect(compiled.prompt).not.toContain("\nnon_diegetic_music: hacked");
  });
});
