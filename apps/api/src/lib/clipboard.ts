import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildLinuxMultiMimePayload,
  WAYLAND_MULTI_MIME_COPY_SCRIPT,
} from "./waylandClipboard";

const CLIPBOARD_IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
};

const CLIPBOARD_VIDEO_MIME_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".m4v": "video/x-m4v",
};

const MAX_CLIPBOARD_FILES = 20;
const MAX_CLIPBOARD_FILE_BYTES = 25 * 1024 * 1024;
const MAX_CLIPBOARD_VIDEO_BYTES = 500 * 1024 * 1024;

export interface ClipboardImagePayload {
  name: string;
  mimeType: string;
  dataBase64: string;
}

export interface ClipboardCommandResult {
  exitCode: number;
  stdout: Uint8Array;
  stderr: Uint8Array;
}

export interface ClipboardDeps {
  platform?: NodeJS.Platform;
  which?: (cmd: string) => string | null;
  run?: (
    cmd: string[],
    opts?: {
      stdin?: Uint8Array;
      env?: Record<string, string | undefined>;
    }
  ) => Promise<ClipboardCommandResult>;
}

const MAC_COPY_FILES_SCRIPT = `
ObjC.import("AppKit");
function decodeEnvB64(name) {
  const env = $.NSProcessInfo.processInfo.environment;
  const val = env.objectForKey($(name));
  if (!val || val.isNil()) return "";
  const data = $.NSData.alloc.initWithBase64EncodedStringOptions(val, 0);
  if (!data || data.isNil()) return "";
  const str = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  return str && !str.isNil() ? ObjC.unwrap(str) : "";
}
function run() {
  const rawPaths = decodeEnvB64("STORYLOOM_CLIPBOARD_PATHS_B64");
  if (!rawPaths) return "fail";
  const paths = JSON.parse(rawPaths);
  if (!Array.isArray(paths) || paths.length === 0) return "fail";
  const captionText = decodeEnvB64("STORYLOOM_CLIPBOARD_TEXT_B64");
  const pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  const arr = $.NSMutableArray.alloc.init;
  for (let i = 0; i < paths.length; i++) {
    arr.addObject($.NSURL.fileURLWithPath($(String(paths[i]))));
  }
  const ok = pb.writeObjects(arr);
  if (ok && captionText) {
    pb.addTypesOwner($.NSArray.arrayWithObject($.NSPasteboardTypeString), $());
    pb.setStringForType($(captionText), $.NSPasteboardTypeString);
  }
  return ok ? "ok" : "fail";
}
`.trim();

const MAC_READ_CLIPBOARD_SCRIPT = `
ObjC.import("AppKit");
function run(argv) {
  const includeImage = argv[0] === "1";
  const pb = $.NSPasteboard.generalPasteboard;
  const files = [];
  const readOpts = $.NSDictionary.dictionaryWithObjectForKey(
    $(true),
    $.NSPasteboardURLReadingFileURLsOnlyKey
  );
  const classes = $.NSArray.arrayWithObject($.NSURL.class);
  const readUrls = pb.readObjectsForClassesOptions(classes, readOpts);
  if (readUrls && !readUrls.isNil()) {
    for (let i = 0; i < readUrls.count; i++) {
      const p = readUrls.objectAtIndex(i).path;
      if (p && !p.isNil()) {
        files.push(ObjC.unwrap(p));
      }
    }
  }
  let image = null;
  if (files.length === 0 && includeImage) {
    const types = [
      ["public.png", "image/png"],
      ["public.jpeg", "image/jpeg"],
      ["org.webmproject.webp", "image/webp"],
      ["com.compuserve.gif", "image/gif"],
    ];
    for (let i = 0; i < types.length; i++) {
      const data = pb.dataForType($(types[i][0]));
      if (data && !data.isNil() && Number(data.length) > 0) {
        image = {
          mimeType: types[i][1],
          dataBase64: ObjC.unwrap(data.base64EncodedStringWithOptions(0)),
        };
        break;
      }
    }
    if (!image) {
      const tiff = pb.dataForType($("public.tiff"));
      if (tiff && !tiff.isNil() && Number(tiff.length) > 0) {
        const rep = $.NSBitmapImageRep.imageRepWithData(tiff);
        if (rep && !rep.isNil()) {
          const png = rep.representationUsingTypeProperties(
            $.NSBitmapImageFileTypePNG,
            $({})
          );
          if (png && !png.isNil() && Number(png.length) > 0) {
            image = {
              mimeType: "image/png",
              dataBase64: ObjC.unwrap(png.base64EncodedStringWithOptions(0)),
            };
          }
        }
      }
    }
  }
  return JSON.stringify({ files, image });
}
`.trim();

const WIN_COPY_FILES_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:STORYLOOM_CLIPBOARD_PATHS_B64))
$paths = $json | ConvertFrom-Json
$list = New-Object System.Collections.Specialized.StringCollection
foreach ($p in @($paths)) {
  [void]$list.Add([string]$p)
}
if ($env:STORYLOOM_CLIPBOARD_TEXT_B64) {
  $text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:STORYLOOM_CLIPBOARD_TEXT_B64))
  $data = New-Object System.Windows.Forms.DataObject
  $data.SetFileDropList($list)
  $data.SetText($text)
  [System.Windows.Forms.Clipboard]::SetDataObject($data, $true)
} else {
  [System.Windows.Forms.Clipboard]::SetFileDropList($list)
}
`.trim();

const WIN_READ_CLIPBOARD_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$files = @()
if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {
  foreach ($f in [System.Windows.Forms.Clipboard]::GetFileDropList()) {
    $files += [string]$f
  }
}
$imageB64 = $null
if ($files.Count -eq 0 -and $env:STORYLOOM_CLIPBOARD_INCLUDE_IMAGE -eq '1' -and [System.Windows.Forms.Clipboard]::ContainsImage()) {
  Add-Type -AssemblyName System.Drawing
  $img = [System.Windows.Forms.Clipboard]::GetImage()
  if ($null -ne $img) {
    try {
      $ms = New-Object System.IO.MemoryStream
      try {
        $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $imageB64 = [System.Convert]::ToBase64String($ms.ToArray())
      } finally {
        $ms.Dispose()
      }
    } finally {
      $img.Dispose()
    }
  }
}
$payload = @{ files = $files; imagePngBase64 = $imageB64 } | ConvertTo-Json -Compress
[Console]::Write([System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($payload)))
`.trim();

async function defaultRun(
  cmd: string[],
  opts?: {
    stdin?: Uint8Array;
    env?: Record<string, string | undefined>;
  }
): Promise<ClipboardCommandResult> {
  const proc = Bun.spawn(cmd, {
    stdin: opts?.stdin,
    stdout: "pipe",
    stderr: "pipe",
    env: opts?.env ? { ...process.env, ...opts.env } : undefined,
  });
  const [stdoutBuf, stderrBuf, exitCode] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).arrayBuffer(),
    proc.exited,
  ]);
  return {
    exitCode,
    stdout: new Uint8Array(stdoutBuf),
    stderr: new Uint8Array(stderrBuf),
  };
}

function resolveDeps(deps?: ClipboardDeps) {
  return {
    platform: deps?.platform ?? process.platform,
    which: deps?.which ?? ((cmd: string) => Bun.which(cmd)),
    run: deps?.run ?? defaultRun,
  };
}

function findWindowsPowerShell(which: (cmd: string) => string | null): string | null {
  return which("powershell.exe") ?? which("powershell") ?? which("pwsh");
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (typeof value === "string" && value.length > 0) {
    return [value];
  }
  return [];
}

async function readImagePayloadsFromPaths(
  filePaths: string[]
): Promise<ClipboardImagePayload[]> {
  const results: ClipboardImagePayload[] = [];
  for (const filePath of filePaths) {
    if (results.length >= MAX_CLIPBOARD_FILES) break;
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
  return results;
}

async function readFirstMediaFileFromPaths(
  filePaths: string[],
  kind: "image" | "video"
): Promise<File | null> {
  const mimeMap =
    kind === "image" ? CLIPBOARD_IMAGE_MIME_BY_EXT : CLIPBOARD_VIDEO_MIME_BY_EXT;
  const maxBytes =
    kind === "image" ? MAX_CLIPBOARD_FILE_BYTES : MAX_CLIPBOARD_VIDEO_BYTES;

  for (const filePath of filePaths) {
    const ext = path.extname(filePath).toLowerCase();
    const mimeType = mimeMap[ext];
    if (!mimeType) continue;
    const file = Bun.file(filePath);
    if (!(await file.exists())) continue;
    if (file.size <= 0 || file.size > maxBytes) continue;
    const bytes = await file.arrayBuffer();
    return new File([bytes], path.basename(filePath), { type: mimeType });
  }
  return null;
}

function fileFromRawImage(
  mimeType: string,
  dataBase64: string
): File | null {
  const bytes = Buffer.from(dataBase64, "base64");
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_CLIPBOARD_FILE_BYTES) {
    return null;
  }
  const ext = mimeType.split("/")[1] || "png";
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], `paste.${ext}`, { type: mimeType });
}

interface RawClipboardSnapshot {
  files: string[];
  image: { mimeType: string; dataBase64: string } | null;
}

async function readMacClipboard(
  includeImage: boolean,
  deps: ReturnType<typeof resolveDeps>
): Promise<RawClipboardSnapshot | null> {
  const osascriptPath = deps.which("osascript");
  if (!osascriptPath) return null;
  try {
    const res = await deps.run([
      osascriptPath,
      "-l",
      "JavaScript",
      "-e",
      MAC_READ_CLIPBOARD_SCRIPT,
      "--",
      includeImage ? "1" : "0",
    ]);
    if (res.exitCode !== 0) return null;
    const raw = new TextDecoder().decode(res.stdout).trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      files?: unknown;
      image?: { mimeType?: unknown; dataBase64?: unknown } | null;
    };
    const files = normalizeStringList(parsed.files);
    const image =
      parsed.image &&
      typeof parsed.image.mimeType === "string" &&
      typeof parsed.image.dataBase64 === "string" &&
      parsed.image.dataBase64.length > 0
        ? {
            mimeType: parsed.image.mimeType,
            dataBase64: parsed.image.dataBase64,
          }
        : null;
    return { files, image };
  } catch {
    return null;
  }
}

async function readWindowsClipboard(
  includeImage: boolean,
  deps: ReturnType<typeof resolveDeps>
): Promise<RawClipboardSnapshot | null> {
  const psPath = findWindowsPowerShell(deps.which);
  if (!psPath) return null;
  try {
    const res = await deps.run(
      [
        psPath,
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-Command",
        WIN_READ_CLIPBOARD_SCRIPT,
      ],
      {
        env: {
          STORYLOOM_CLIPBOARD_INCLUDE_IMAGE: includeImage ? "1" : "0",
        },
      }
    );
    if (res.exitCode !== 0) return null;
    const b64 = new TextDecoder().decode(res.stdout).trim();
    if (!b64) return null;
    const jsonText = Buffer.from(b64, "base64").toString("utf8");
    const parsed = JSON.parse(jsonText) as {
      files?: unknown;
      imagePngBase64?: unknown;
    };
    const files = normalizeStringList(parsed.files);
    const image =
      typeof parsed.imagePngBase64 === "string" &&
      parsed.imagePngBase64.length > 0
        ? {
            mimeType: "image/png",
            dataBase64: parsed.imagePngBase64,
          }
        : null;
    return { files, image };
  } catch {
    return null;
  }
}

async function runWlPaste(
  args: string[],
  deps: ReturnType<typeof resolveDeps>
): Promise<Uint8Array | null> {
  const wlPastePath = deps.which("wl-paste");
  if (!wlPastePath) return null;
  try {
    const res = await deps.run([wlPastePath, ...args]);
    if (res.exitCode !== 0) return null;
    return res.stdout;
  } catch {
    return null;
  }
}

async function readLinuxClipboard(
  includeImage: boolean,
  deps: ReturnType<typeof resolveDeps>
): Promise<RawClipboardSnapshot | null> {
  const typesBuf = await runWlPaste(["--list-types"], deps);
  if (!typesBuf) return null;
  const types = new TextDecoder()
    .decode(typesBuf)
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);

  const files: string[] = [];
  if (types.includes("text/uri-list")) {
    const uriBuf = await runWlPaste(
      ["--no-newline", "--type", "text/uri-list"],
      deps
    );
    if (uriBuf) {
      const uris = new TextDecoder()
        .decode(uriBuf)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"));
      for (const uri of uris) {
        if (!uri.startsWith("file://")) continue;
        try {
          files.push(fileURLToPath(uri));
        } catch {
          continue;
        }
      }
    }
  }

  let image: { mimeType: string; dataBase64: string } | null = null;
  if (files.length === 0 && includeImage) {
    const imageType = types.find((t) =>
      ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(t)
    );
    if (imageType) {
      const imgBuf = await runWlPaste(["--type", imageType], deps);
      if (
        imgBuf &&
        imgBuf.byteLength > 0 &&
        imgBuf.byteLength <= MAX_CLIPBOARD_FILE_BYTES
      ) {
        image = {
          mimeType: imageType,
          dataBase64: Buffer.from(imgBuf).toString("base64"),
        };
      }
    }
  }

  return { files, image };
}

async function readSystemClipboardSnapshot(
  includeImage: boolean,
  deps: ReturnType<typeof resolveDeps>
): Promise<RawClipboardSnapshot | null> {
  if (deps.platform === "darwin") {
    return readMacClipboard(includeImage, deps);
  }
  if (deps.platform === "win32") {
    return readWindowsClipboard(includeImage, deps);
  }
  if (deps.platform === "linux") {
    return readLinuxClipboard(includeImage, deps);
  }
  return null;
}

export async function readImagesFromSystemClipboard(
  rawDeps?: ClipboardDeps
): Promise<ClipboardImagePayload[]> {
  const deps = resolveDeps(rawDeps);
  const snapshot = await readSystemClipboardSnapshot(true, deps);
  if (!snapshot) return [];

  if (snapshot.files.length > 0) {
    const fromFiles = await readImagePayloadsFromPaths(snapshot.files);
    if (fromFiles.length > 0) return fromFiles;
  }

  if (snapshot.image) {
    const bytes = Buffer.from(snapshot.image.dataBase64, "base64");
    if (bytes.byteLength > 0 && bytes.byteLength <= MAX_CLIPBOARD_FILE_BYTES) {
      const ext = snapshot.image.mimeType.split("/")[1] || "png";
      return [
        {
          name: `paste.${ext}`,
          mimeType: snapshot.image.mimeType,
          dataBase64: snapshot.image.dataBase64,
        },
      ];
    }
  }

  return [];
}

export async function readFirstMediaFileFromSystemClipboard(
  kind: "image" | "video",
  rawDeps?: ClipboardDeps
): Promise<File | null> {
  const deps = resolveDeps(rawDeps);
  const snapshot = await readSystemClipboardSnapshot(kind === "image", deps);
  if (!snapshot) return null;

  if (snapshot.files.length > 0) {
    const file = await readFirstMediaFileFromPaths(snapshot.files, kind);
    if (file) return file;
  }

  if (kind === "image" && snapshot.image) {
    return fileFromRawImage(snapshot.image.mimeType, snapshot.image.dataBase64);
  }

  return null;
}

export type CopyFilesResult =
  | { ok: true }
  | { ok: false; unsupported?: boolean; error: string };

export interface CopyFilesOptions {
  /** Optional plain text offered alongside file URIs (e.g. "图1: xxx 图2: xxx"). */
  text?: string;
}

export async function copyFileUrisToSystemClipboard(
  absPaths: string[],
  rawDeps?: ClipboardDeps,
  options?: CopyFilesOptions
): Promise<CopyFilesResult> {
  const deps = resolveDeps(rawDeps);
  const text = options?.text?.trim() || "";

  try {
    if (deps.platform === "darwin") {
      const osascriptPath = deps.which("osascript");
      if (!osascriptPath) {
        return {
          ok: false,
          unsupported: true,
          error:
            "未检测到 osascript，无法写入剪贴板（请改用「一键复制人物参考合图」）",
        };
      }
      const pathsB64 = Buffer.from(JSON.stringify(absPaths), "utf8").toString(
        "base64"
      );
      const env: Record<string, string | undefined> = {
        STORYLOOM_CLIPBOARD_PATHS_B64: pathsB64,
      };
      if (text) {
        env.STORYLOOM_CLIPBOARD_TEXT_B64 = Buffer.from(text, "utf8").toString(
          "base64"
        );
      }
      const res = await deps.run(
        [osascriptPath, "-l", "JavaScript", "-e", MAC_COPY_FILES_SCRIPT],
        { env }
      );
      const out = new TextDecoder().decode(res.stdout).trim();
      if (res.exitCode !== 0 || out !== "ok") {
        return {
          ok: false,
          error: `macOS 剪贴板写入失败（退出码 ${res.exitCode}），请改用「一键复制人物参考合图」`,
        };
      }
      return { ok: true };
    }

    if (deps.platform === "win32") {
      const psPath = findWindowsPowerShell(deps.which);
      if (!psPath) {
        return {
          ok: false,
          unsupported: true,
          error:
            "未检测到 PowerShell，无法写入多文件剪贴板（请改用「一键复制人物参考合图」）",
        };
      }
      const pathsB64 = Buffer.from(JSON.stringify(absPaths), "utf8").toString(
        "base64"
      );
      const env: Record<string, string | undefined> = {
        STORYLOOM_CLIPBOARD_PATHS_B64: pathsB64,
      };
      if (text) {
        env.STORYLOOM_CLIPBOARD_TEXT_B64 = Buffer.from(text, "utf8").toString(
          "base64"
        );
      }
      const res = await deps.run(
        [
          psPath,
          "-NoProfile",
          "-NonInteractive",
          "-STA",
          "-Command",
          WIN_COPY_FILES_SCRIPT,
        ],
        { env }
      );
      if (res.exitCode !== 0) {
        return {
          ok: false,
          error: `Windows 剪贴板写入失败（退出码 ${res.exitCode}），请改用「一键复制人物参考合图」`,
        };
      }
      return { ok: true };
    }

    if (deps.platform === "linux") {
      const uriList =
        absPaths.map((p) => pathToFileURL(p).href).join("\r\n") + "\r\n";

      if (text) {
        const pythonPath = deps.which("python3");
        if (pythonPath) {
          const payload = buildLinuxMultiMimePayload(uriList, text);
          const pyRes = await deps.run(
            [pythonPath, "-c", WAYLAND_MULTI_MIME_COPY_SCRIPT],
            {
              stdin: new TextEncoder().encode(JSON.stringify(payload)),
            }
          );
          if (pyRes.exitCode === 0) {
            return { ok: true };
          }
        }
      }

      const wlCopyPath = deps.which("wl-copy");
      if (!wlCopyPath) {
        return {
          ok: false,
          unsupported: true,
          error:
            "未检测到 wl-copy，无法写入多文件剪贴板（请改用「一键复制人物参考合图」）",
        };
      }
      const res = await deps.run([wlCopyPath, "--type", "text/uri-list"], {
        stdin: new TextEncoder().encode(uriList),
      });
      if (res.exitCode !== 0) {
        return {
          ok: false,
          error: `wl-copy 执行失败（退出码 ${res.exitCode}），请改用「一键复制人物参考合图」`,
        };
      }
      return { ok: true };
    }

    return {
      ok: false,
      unsupported: true,
      error: `当前系统（${deps.platform}）暂不支持多文件剪贴板，请改用「一键复制人物参考合图」`,
    };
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
