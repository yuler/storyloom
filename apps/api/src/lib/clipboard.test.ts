import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  copyFileUrisToSystemClipboard,
  readFirstMediaFileFromSystemClipboard,
  readImagesFromSystemClipboard,
  type ClipboardCommandResult,
} from "./clipboard";

const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

const enc = (text: string) => new TextEncoder().encode(text);

function okResult(stdout = ""): ClipboardCommandResult {
  return { exitCode: 0, stdout: enc(stdout), stderr: new Uint8Array() };
}

describe("clipboard cross-platform support", () => {
  let tmpDir: string;
  let pngPath: string;
  let mp4Path: string;
  let txtPath: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "storyloom-clip-test-"));
    pngPath = path.join(tmpDir, "定妆照 1.png");
    mp4Path = path.join(tmpDir, "clip.mp4");
    txtPath = path.join(tmpDir, "note.txt");
    await fs.writeFile(pngPath, TINY_PNG_BYTES);
    await fs.writeFile(mp4Path, Buffer.from("fake-mp4-data"));
    await fs.writeFile(txtPath, "hello");
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe("macOS (darwin)", () => {
    test("writes a single file via osascript JXA with UTF-8 Base64 env", async () => {
      let capturedCmd: string[] = [];
      let capturedEnv: Record<string, string | undefined> | undefined;
      const res = await copyFileUrisToSystemClipboard([pngPath], {
        platform: "darwin",
        which: (cmd) => (cmd === "osascript" ? "/usr/bin/osascript" : null),
        run: async (cmd, opts) => {
          capturedCmd = cmd;
          capturedEnv = opts?.env;
          return okResult("ok\n");
        },
      });

      expect(res).toEqual({ ok: true });
      expect(capturedCmd.slice(0, 4)).toEqual([
        "/usr/bin/osascript",
        "-l",
        "JavaScript",
        "-e",
      ]);
      const decodedPaths = JSON.parse(
        Buffer.from(
          capturedEnv?.STORYLOOM_CLIPBOARD_PATHS_B64 ?? "",
          "base64"
        ).toString("utf8")
      );
      expect(decodedPaths).toEqual([pngPath]);
      expect(capturedEnv?.STORYLOOM_CLIPBOARD_TEXT_B64).toBeUndefined();
    });

    test("writes multiple files and optional caption text via osascript on macOS", async () => {
      let capturedEnv: Record<string, string | undefined> | undefined;
      const res = await copyFileUrisToSystemClipboard(
        [pngPath, mp4Path],
        {
          platform: "darwin",
          which: (cmd) => (cmd === "osascript" ? "/usr/bin/osascript" : null),
          run: async (_cmd, opts) => {
            capturedEnv = opts?.env;
            return okResult("ok\n");
          },
        },
        { text: "图1: 林深 图2: 顾舟" }
      );

      expect(res).toEqual({ ok: true });
      const decodedPaths = JSON.parse(
        Buffer.from(
          capturedEnv?.STORYLOOM_CLIPBOARD_PATHS_B64 ?? "",
          "base64"
        ).toString("utf8")
      );
      expect(decodedPaths).toEqual([pngPath, mp4Path]);
      const decodedText = Buffer.from(
        capturedEnv?.STORYLOOM_CLIPBOARD_TEXT_B64 ?? "",
        "base64"
      ).toString("utf8");
      expect(decodedText).toBe("图1: 林深 图2: 顾舟");
    });

    test("returns error when osascript fails", async () => {
      const res = await copyFileUrisToSystemClipboard([pngPath], {
        platform: "darwin",
        which: (cmd) => (cmd === "osascript" ? "/usr/bin/osascript" : null),
        run: async () => ({
          exitCode: 1,
          stdout: new Uint8Array(),
          stderr: enc("err"),
        }),
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain("macOS");
      }
    });

    test("reads image files from macOS clipboard", async () => {
      const files = await readImagesFromSystemClipboard({
        platform: "darwin",
        which: (cmd) => (cmd === "osascript" ? "/usr/bin/osascript" : null),
        run: async () =>
          okResult(JSON.stringify({ files: [txtPath, pngPath], image: null })),
      });

      expect(files).toHaveLength(1);
      expect(files[0]?.name).toBe("定妆照 1.png");
      expect(files[0]?.mimeType).toBe("image/png");
      expect(files[0]?.dataBase64).toBe(TINY_PNG_BYTES.toString("base64"));
    });

    test("reads raw image from macOS clipboard when no files present", async () => {
      const file = await readFirstMediaFileFromSystemClipboard("image", {
        platform: "darwin",
        which: (cmd) => (cmd === "osascript" ? "/usr/bin/osascript" : null),
        run: async () =>
          okResult(
            JSON.stringify({
              files: [],
              image: {
                mimeType: "image/png",
                dataBase64: TINY_PNG_BYTES.toString("base64"),
              },
            })
          ),
      });

      expect(file).not.toBeNull();
      expect(file?.name).toBe("paste.png");
      expect(file?.type).toBe("image/png");
      expect(file?.size).toBe(TINY_PNG_BYTES.byteLength);
    });
  });

  describe("Windows (win32)", () => {
    test("writes multiple files via PowerShell -STA with UTF-8 Base64 env", async () => {
      let capturedCmd: string[] = [];
      let capturedEnv: Record<string, string | undefined> | undefined;
      const winPaths = ["C:\\角色\\定妆照 1.png", "C:\\角色\\定妆照 2.jpg"];

      const res = await copyFileUrisToSystemClipboard(winPaths, {
        platform: "win32",
        which: (cmd) =>
          cmd === "powershell.exe"
            ? "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
            : null,
        run: async (cmd, opts) => {
          capturedCmd = cmd;
          capturedEnv = opts?.env;
          return okResult();
        },
      });

      expect(res).toEqual({ ok: true });
      expect(capturedCmd.slice(0, 5)).toEqual([
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-Command",
      ]);
      const decoded = JSON.parse(
        Buffer.from(
          capturedEnv?.STORYLOOM_CLIPBOARD_PATHS_B64 ?? "",
          "base64"
        ).toString("utf8")
      );
      expect(decoded).toEqual(winPaths);
    });

    test("returns error when PowerShell is missing", async () => {
      const res = await copyFileUrisToSystemClipboard([pngPath], {
        platform: "win32",
        which: () => null,
        run: async () => okResult(),
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain("PowerShell");
      }
    });

    test("reads file drop list (including single-string edge case) and skips image for video", async () => {
      let includeImageEnv: string | undefined;
      const payload = Buffer.from(
        JSON.stringify({ files: mp4Path, imagePngBase64: null }),
        "utf8"
      ).toString("base64");

      const file = await readFirstMediaFileFromSystemClipboard("video", {
        platform: "win32",
        which: (cmd) => (cmd === "pwsh" ? "C:\\Program Files\\PowerShell\\7\\pwsh.exe" : null),
        run: async (_cmd, opts) => {
          includeImageEnv = opts?.env?.STORYLOOM_CLIPBOARD_INCLUDE_IMAGE;
          return okResult(payload);
        },
      });

      expect(includeImageEnv).toBe("0");
      expect(file).not.toBeNull();
      expect(file?.name).toBe("clip.mp4");
      expect(file?.type).toBe("video/mp4");
    });

    test("writes file URIs and caption text via Windows PowerShell DataObject", async () => {
      let capturedEnv: Record<string, string | undefined> | undefined;
      const res = await copyFileUrisToSystemClipboard(
        [pngPath, mp4Path],
        {
          platform: "win32",
          which: (cmd) => (cmd === "powershell.exe" ? "powershell.exe" : null),
          run: async (_cmd, opts) => {
            capturedEnv = opts?.env;
            return okResult();
          },
        },
        { text: "图1: A 图2: B" }
      );

      expect(res).toEqual({ ok: true });
      expect(
        Buffer.from(capturedEnv?.STORYLOOM_CLIPBOARD_TEXT_B64 ?? "", "base64").toString("utf8")
      ).toBe("图1: A 图2: B");
    });

    test("reads raw PNG image from Windows clipboard", async () => {
      const payload = Buffer.from(
        JSON.stringify({
          files: [],
          imagePngBase64: TINY_PNG_BYTES.toString("base64"),
        }),
        "utf8"
      ).toString("base64");

      const images = await readImagesFromSystemClipboard({
        platform: "win32",
        which: (cmd) => (cmd === "powershell.exe" ? "powershell.exe" : null),
        run: async () => okResult(payload),
      });

      expect(images).toHaveLength(1);
      expect(images[0]?.name).toBe("paste.png");
      expect(images[0]?.mimeType).toBe("image/png");
      expect(images[0]?.dataBase64).toBe(TINY_PNG_BYTES.toString("base64"));
    });
  });

  describe("Linux (linux)", () => {
    test("writes file URIs via wl-copy", async () => {
      let capturedStdin = "";
      const res = await copyFileUrisToSystemClipboard([pngPath], {
        platform: "linux",
        which: (cmd) => (cmd === "wl-copy" ? "/usr/bin/wl-copy" : null),
        run: async (_cmd, opts) => {
          capturedStdin = new TextDecoder().decode(opts?.stdin);
          return okResult();
        },
      });

      expect(res).toEqual({ ok: true });
      expect(capturedStdin).toBe(`${pathToFileURL(pngPath).href}\r\n`);
    });

    test("writes file URIs and caption text via python3 Wayland multi-MIME helper", async () => {
      let capturedCmd: string[] = [];
      let capturedStdin = "";
      const res = await copyFileUrisToSystemClipboard(
        [pngPath],
        {
          platform: "linux",
          which: (cmd) =>
            cmd === "python3"
              ? "/usr/bin/python3"
              : cmd === "wl-copy"
                ? "/usr/bin/wl-copy"
                : null,
          run: async (cmd, opts) => {
            capturedCmd = cmd;
            capturedStdin = new TextDecoder().decode(opts?.stdin);
            return okResult();
          },
        },
        { text: "图1: 王建武" }
      );

      expect(res).toEqual({ ok: true });
      expect(capturedCmd[0]).toBe("/usr/bin/python3");
      const parsed = JSON.parse(capturedStdin) as Record<string, string>;
      expect(parsed["text/uri-list"]).toBe(`${pathToFileURL(pngPath).href}\r\n`);
      expect(parsed["text/plain;charset=utf-8"]).toBe("图1: 王建武");
      expect(parsed["text/plain"]).toBe("图1: 王建武");
      expect(parsed.UTF8_STRING).toBe("图1: 王建武");
    });

    test("falls back to wl-copy when python3 multi-MIME helper fails", async () => {
      const cmds: string[][] = [];
      const res = await copyFileUrisToSystemClipboard(
        [pngPath],
        {
          platform: "linux",
          which: (cmd) =>
            cmd === "python3"
              ? "/usr/bin/python3"
              : cmd === "wl-copy"
                ? "/usr/bin/wl-copy"
                : null,
          run: async (cmd) => {
            cmds.push(cmd);
            if (cmd[0] === "/usr/bin/python3") {
              return { exitCode: 1, stdout: new Uint8Array(), stderr: enc("fail") };
            }
            return okResult();
          },
        },
        { text: "图1: 王建武" }
      );

      expect(res).toEqual({ ok: true });
      expect(cmds).toHaveLength(2);
      expect(cmds[1]).toEqual(["/usr/bin/wl-copy", "--type", "text/uri-list"]);
    });

    test("returns wl-copy missing error on linux", async () => {
      const res = await copyFileUrisToSystemClipboard([pngPath], {
        platform: "linux",
        which: () => null,
        run: async () => okResult(),
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain("wl-copy");
      }
    });

    test("reads file URIs via wl-paste", async () => {
      const images = await readImagesFromSystemClipboard({
        platform: "linux",
        which: (cmd) => (cmd === "wl-paste" ? "/usr/bin/wl-paste" : null),
        run: async (cmd) => {
          if (cmd.includes("--list-types")) {
            return okResult("text/uri-list\n");
          }
          return okResult(`${pathToFileURL(pngPath).href}\r\n`);
        },
      });

      expect(images).toHaveLength(1);
      expect(images[0]?.name).toBe("定妆照 1.png");
    });
  });
});
