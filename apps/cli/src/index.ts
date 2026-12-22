#!/usr/bin/env bun
import { runCli } from "./program";

const exitCode = await runCli({
  argv: process.argv.slice(2),
});
process.exit(exitCode);
