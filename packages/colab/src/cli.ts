#!/usr/bin/env bun
import path from "node:path";
import { parseArgs } from "node:util";
import { JobSchema } from "@storyloom/shared";
import { createColabBackend } from "./colabBackend";
import { createDryRunBackend } from "./dryRunBackend";
import { runJob } from "./runJob";

const USAGE = `Usage: bun run colab <job.json> [--out-dir DIR] [--gpu L4,A100] [--budget CU] [--reuse-session] [--keep-session] [--dry-run] [--step-ms N]
Events are printed as JSON lines on stdout; logs go to stderr.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "out-dir": { type: "string" },
    gpu: { type: "string" },
    budget: { type: "string" },
    "reuse-session": { type: "boolean", default: false },
    "keep-session": { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    "step-ms": { type: "string" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help || positionals.length !== 1) {
  console.error(USAGE);
  process.exit(values.help ? 0 : 2);
}

const jobPath = path.resolve(positionals[0]);
const job = JobSchema.parse(await Bun.file(jobPath).json());
const outDir = path.resolve(
  values["out-dir"] ?? path.join(path.dirname(jobPath), "out")
);

const controller = new AbortController();
let abortCount = 0;
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(sig, () => {
    abortCount += 1;
    if (abortCount >= 2) {
      console.error(`[cli] Second ${sig} received, exiting immediately.`);
      process.exit(130);
    }
    console.error(`[cli] ${sig} received, aborting and stopping session...`);
    controller.abort();
  });
}

const log = (line: string) => console.error(line);
const backend = values["dry-run"]
  ? createDryRunBackend({
      signal: controller.signal,
      log,
      stepMs: values["step-ms"] ? Number(values["step-ms"]) : undefined,
    })
  : createColabBackend({ signal: controller.signal, log });

let budgetCu: number | undefined;
if (values.budget !== undefined) {
  const parsed = Number(values.budget);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    console.error(`Invalid --budget value: "${values.budget}" (must be a positive number)`);
    process.exit(2);
  }
  budgetCu = parsed;
}

const summary = await runJob({
  job,
  baseDir: path.dirname(jobPath),
  outDir,
  backend,
  gpu: values.gpu,
  budgetCu,
  reuseSession: values["reuse-session"],
  keepSession: values["keep-session"],
  signal: controller.signal,
  onEvent: (e) => console.log(JSON.stringify(e)),
  log,
});

console.error(JSON.stringify(summary, null, 2));
process.exit(summary.status === "done" ? 0 : 1);
