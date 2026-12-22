import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getAssetsDir } from "../config";
import type { AppDb } from "../db";
import { assets } from "../db/schema";
import { saveUploadedFile, toAssetDto } from "../lib/assets";

const CopyFilesBodySchema = z.object({
  assetIds: z.array(z.string().min(1)).min(1),
});

const CLIPBOARD_IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
};
const MAX_CLIPBOARD_FILES = 20;
const MAX_CLIPBOARD_FILE_BYTES = 25 * 1024 * 1024;

export interface ClipboardImagePayload {
  name: string;
  mimeType: string;
  dataBase64: string;
}

async function runWlPaste(args: string[]): Promise<Uint8Array | null> {
  const wlPastePath = Bun.which("wl-paste");
  if (!wlPastePath) return null;
  try {
    const proc = Bun.spawn([wlPastePath, ...args], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const [stdout, code] = await Promise.all([
      new Response(proc.stdout).arrayBuffer(),
      proc.exited,
    ]);
    if (code !== 0) return null;
    return new Uint8Array(stdout);
  } catch {
    return null;
  }
}

async function readImagesFromSystemClipboard(): Promise<
  ClipboardImagePayload[]
> {
  const typesBuf = await runWlPaste(["--list-types"]);
  if (!typesBuf) return [];
  const types = new TextDecoder()
    .decode(typesBuf)
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (types.includes("text/uri-list")) {
    const uriBuf = await runWlPaste(["--no-newline", "--type", "text/uri-list"]);
    if (uriBuf) {
      const uris = new TextDecoder()
        .decode(uriBuf)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"));
      const results: ClipboardImagePayload[] = [];
      for (const uri of uris) {
        if (results.length >= MAX_CLIPBOARD_FILES) break;
        if (!uri.startsWith("file://")) continue;
        let filePath: string;
        try {
          filePath = fileURLToPath(uri);
        } catch {
          continue;
        }
        const ext = path.extname(filePath).toLowerCase();
        const mimeType = CLIPBOARD_IMAGE_MIME_BY_EXT[ext];
        if (!mimeType) continue;
        const file = Bun.file(filePath);
        if (!(await file.exists())) continue;
        if (file.size <= 0 || file.size > MAX_CLIPBOARD_FILE_BYTES) continue;
        const bytes = Buffer.from(await file.arrayBuffer());
        results.push({
          name: path.basename(filePath),
          mimeType,
          dataBase64: bytes.toString("base64"),
        });
      }
      if (results.length > 0) return results;
    }
  }

  const imageType = types.find((t) =>
    ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(t)
  );
  if (imageType) {
    const imgBuf = await runWlPaste(["--type", imageType]);
    if (
      imgBuf &&
      imgBuf.byteLength > 0 &&
      imgBuf.byteLength <= MAX_CLIPBOARD_FILE_BYTES
    ) {
      const ext = imageType.split("/")[1] || "png";
      return [
        {
          name: `paste.${ext}`,
          mimeType: imageType,
          dataBase64: Buffer.from(imgBuf).toString("base64"),
        },
      ];
    }
  }

  return [];
}

async function copyFileUrisToSystemClipboard(
  absPaths: string[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const wlCopyPath = Bun.which("wl-copy");
  if (!wlCopyPath) {
    return {
      ok: false,
      error: "未检测到 wl-copy，无法写入多文件剪贴板（请使用「复制人物参考合图」）",
    };
  }

  const uriList =
    absPaths.map((p) => pathToFileURL(p).href).join("\r\n") + "\r\n";

  try {
    const proc = Bun.spawn([wlCopyPath, "--type", "text/uri-list"], {
      stdin: new TextEncoder().encode(uriList),
      stdout: "ignore",
      stderr: "ignore",
    });
    const code = await proc.exited;
    if (code !== 0) {
      return {
        ok: false,
        error: `wl-copy 执行失败（退出码 ${code}），请改用「复制人物参考合图」`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `写入系统剪贴板失败：${err.message}`
          : "写入系统剪贴板失败",
    };
  }
}

export function createAssetsRoutes(db: AppDb) {
  const app = new Hono();

  app.post("/", async (c) => {
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      return c.json({ error: "Missing multipart field 'file'" }, 400);
    }
    const asset = await saveUploadedFile(db, file);
    return c.json(asset, 201);
  });

  app.post("/copy-files", async (c) => {
    const parsed = CopyFilesBodySchema.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!parsed.success) {
      return c.json({ error: "请提供至少一个有效的 assetId" }, 400);
    }

    const { assetIds } = parsed.data;
    const rows = await db
      .select()
      .from(assets)
      .where(inArray(assets.id, assetIds));
    const rowById = new Map(rows.map((r) => [r.id, r]));

    const assetsDir = path.resolve(getAssetsDir());
    const absPaths: string[] = [];
    for (const id of assetIds) {
      const row = rowById.get(id);
      if (!row) {
        return c.json({ error: `Asset not found: ${id}` }, 404);
      }
      const absPath = path.resolve(assetsDir, row.relPath);
      if (
        absPath !== assetsDir &&
        !absPath.startsWith(assetsDir + path.sep)
      ) {
        return c.json({ error: `Invalid asset path: ${id}` }, 400);
      }
      if (!(await Bun.file(absPath).exists())) {
        return c.json({ error: `Asset file missing on disk: ${id}` }, 404);
      }
      absPaths.push(absPath);
    }

    const res = await copyFileUrisToSystemClipboard(absPaths);
    if (!res.ok) {
      return c.json({ error: res.error }, 500);
    }

    return c.json({ ok: true, count: absPaths.length });
  });

  app.post("/clipboard-images", async (c) => {
    const files = await readImagesFromSystemClipboard();
    return c.json({ files });
  });

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.assets.findFirst({
      where: eq(assets.id, id),
    });
    if (!row) return c.json({ error: "Asset not found" }, 404);
    return c.json(toAssetDto(row));
  });

  app.get("/:id/file", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.assets.findFirst({
      where: eq(assets.id, id),
    });
    if (!row) return c.json({ error: "Asset not found" }, 404);

    const absPath = path.join(getAssetsDir(), row.relPath);
    const bunFile = Bun.file(absPath);
    if (!(await bunFile.exists())) {
      return c.json({ error: "Asset file missing on disk" }, 404);
    }

    return new Response(bunFile, {
      headers: {
        "Content-Type": row.mimeType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  });

  return app;
}
