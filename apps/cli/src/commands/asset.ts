import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
import { emitResult } from "../io";

export function registerAssetCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const asset = program
    .command("asset")
    .description("Upload, inspect, or download binary assets");

  asset
    .command("upload <filePath>")
    .description("Upload a local file as a Storyloom asset")
    .action(async (filePath: string) => {
      const { rt, api } = getCtx();
      const file = Bun.file(filePath);
      const form = new FormData();
      form.append("file", file, basename(filePath));
      const data = await api.postForm<{ id: string; url: string }>(
        "/api/assets",
        form
      );
      emitResult(rt, data, () => `Uploaded asset ${data.id} (${data.url})`);
    });

  asset
    .command("get <id>")
    .description("Get asset metadata")
    .action(async (id: string) => {
      const { rt, api } = getCtx();
      const data = await api.get(`/api/assets/${encodeURIComponent(id)}`);
      emitResult(rt, data);
    });

  asset
    .command("download <id> <outPath>")
    .description("Download an asset binary to a local path")
    .action(async (id: string, outPath: string) => {
      const { rt, api } = getCtx();
      const { bytes, contentType } = await api.requestBytes(
        `/api/assets/${encodeURIComponent(id)}/file`
      );
      await writeFile(outPath, bytes);
      emitResult(
        rt,
        { ok: true, id, outPath, bytes: bytes.byteLength, contentType },
        () => `Saved asset ${id} (${bytes.byteLength} bytes) to ${outPath}`
      );
    });
}
