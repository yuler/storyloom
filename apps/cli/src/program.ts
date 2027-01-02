import { Command } from "commander";
import { ApiClient, CliError, DryRunAbort, type CliRuntime } from "./client";
import { registerAssetCommands } from "./commands/asset";
import { registerCharacterCommands } from "./commands/character";
import { registerEpisodeCommands } from "./commands/episode";
import { registerProjectCommands } from "./commands/project";
import { registerProjectAssetCommands } from "./commands/projectAsset";
import { registerQueueCommands } from "./commands/queue";
import { registerSceneCommands } from "./commands/scene";
import { registerShotCommands } from "./commands/shot";
import { registerStorageCommands } from "./commands/storage";
import { emitResult, shouldOutputJson } from "./io";

export interface RunCliOptions {
  argv: string[];
  apiUrl?: string;
  isTTY?: boolean;
  fetchImpl?: typeof fetch;
  writeOut?: (text: string) => void;
  writeErr?: (text: string) => void;
  readStdin?: () => Promise<string>;
  promptConfirm?: (message: string) => Promise<boolean>;
}

async function defaultReadStdin(): Promise<string> {
  return await new Response(Bun.stdin.stream()).text();
}

async function defaultPromptConfirm(message: string): Promise<boolean> {
  process.stderr.write(message);
  const reader = Bun.stdin.stream().getReader();
  try {
    let acc = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      acc += new TextDecoder().decode(value);
      if (acc.includes("\n")) break;
    }
    const answer = acc.trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    reader.releaseLock();
  }
}

export async function runCli(options: RunCliOptions): Promise<number> {
  const rawPort = process.env.STORYLOOM_API_PORT?.trim();
  const parsedPort = rawPort ? Number(rawPort) : 17321;
  const apiPort =
    Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
      ? String(parsedPort)
      : "17321";
  const defaultApiUrl =
    options.apiUrl ??
    process.env.STORYLOOM_API_URL ??
    `http://127.0.0.1:${apiPort}`;
  const writeOut = options.writeOut ?? ((s) => process.stdout.write(s));
  const writeErr = options.writeErr ?? ((s) => process.stderr.write(s));
  const isTTY = options.isTTY ?? Boolean(process.stdout.isTTY);
  const isInputTTY = options.isTTY ?? Boolean(process.stdin.isTTY);
  const fetchImpl = options.fetchImpl ?? fetch;
  const readStdin = options.readStdin ?? defaultReadStdin;
  const promptConfirm = options.promptConfirm ?? defaultPromptConfirm;

  const program = new Command();
  program
    .name("storyloom")
    .description("Storyloom CLI — operate Storyloom projects, scripts, canvas, and render queue")
    .version("0.1.0")
    .option("--api-url <url>", "Storyloom API base URL", defaultApiUrl)
    .option("--json", "Force JSON output even in a TTY", false)
    .option("-y, --yes", "Confirm irreversible operations without prompting", false)
    .option("--dry-run", "Preview destructive/overwrite operations without executing (exit 0)", false)
    .exitOverride()
    .configureOutput({
      writeOut,
      writeErr,
    });

  const getCtx = (): { rt: CliRuntime; api: ApiClient } => {
    const opts = program.opts<{
      apiUrl: string;
      json: boolean;
      yes: boolean;
      dryRun: boolean;
    }>();
    const rt: CliRuntime = {
      apiUrl: opts.apiUrl,
      forceJson: Boolean(opts.json),
      yes: Boolean(opts.yes),
      dryRun: Boolean(opts.dryRun),
      isTTY,
      isInputTTY,
      fetchImpl,
      writeOut,
      writeErr,
      readStdin,
      promptConfirm,
    };
    return { rt, api: new ApiClient(opts.apiUrl, fetchImpl) };
  };

  program
    .command("health")
    .description("Check Storyloom API health and text model configuration")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.get<{
        ok: boolean;
        textModelConfigured?: boolean;
        textModelProvider?: string;
        textModel?: string;
        storage?: {
          dbDriver?: string;
          assetDriver?: string;
          machineId?: string;
        };
      }>("/api/health");
      emitResult(rt, data, () => {
        const provider = data.textModelProvider ?? "deepseek";
        const model = data.textModel ? `/${data.textModel}` : "";
        const status = data.textModelConfigured
          ? "configured"
          : "not configured";
        const storage = data.storage
          ? `, db: ${data.storage.dbDriver ?? "local"}, assets: ${data.storage.assetDriver ?? "local"}`
          : "";
        return `API OK (text model: ${provider}${model}, ${status}${storage})`;
      });
    });

  registerProjectCommands(program, getCtx);
  registerProjectAssetCommands(program, getCtx);
  registerEpisodeCommands(program, getCtx);
  registerSceneCommands(program, getCtx);
  registerShotCommands(program, getCtx);
  registerCharacterCommands(program, getCtx);
  registerAssetCommands(program, getCtx);
  registerQueueCommands(program, getCtx);
  registerStorageCommands(program, getCtx);

  try {
    await program.parseAsync(options.argv, { from: "user" });
    return 0;
  } catch (err) {
    if (err instanceof DryRunAbort) {
      return 0;
    }
    // Commander exits cleanly for --help / --version
    if (
      typeof err === "object" &&
      err !== null &&
      "exitCode" in err &&
      (err as { exitCode: number }).exitCode === 0
    ) {
      return 0;
    }

    const opts = program.opts<{ json?: boolean }>();
    const rtStub = { forceJson: Boolean(opts.json), isTTY } as CliRuntime;

    if (err instanceof CliError) {
      if (shouldOutputJson(rtStub)) {
        writeErr(
          `${JSON.stringify({ error: err.message, ...(err.details ? { details: err.details } : {}) }, null, 2)}\n`
        );
      } else {
        writeErr(`Error: ${err.message}\n`);
      }
      return err.exitCode;
    }

    if (
      typeof err === "object" &&
      err !== null &&
      "exitCode" in err &&
      typeof (err as { exitCode: number }).exitCode === "number"
    ) {
      return (err as { exitCode: number }).exitCode;
    }

    const msg = err instanceof Error ? err.message : String(err);
    if (shouldOutputJson(rtStub)) {
      writeErr(`${JSON.stringify({ error: msg }, null, 2)}\n`);
    } else {
      writeErr(`Error: ${msg}\n`);
    }
    return 1;
  }
}
