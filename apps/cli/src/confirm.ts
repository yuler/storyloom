import { CliError, DryRunAbort, type CliRuntime } from "./client";
import { emitResult } from "./io";

export interface ConfirmActionSpec {
  action: string;
  target: string;
  summary: string;
}

/**
 * Guard irreversible operations (delete, overwrite, stop GPU session).
 * - If `--dry-run` is passed, emit the confirmation summary and exit 0 without mutating.
 * - If `--yes` is passed, proceed immediately.
 * - If running in an interactive TTY, prompt `y/N`.
 * - If non-TTY (AI Agent / script) without `--yes`, refuse with a structured error.
 */
export async function requireConfirmation(
  rt: CliRuntime,
  spec: ConfirmActionSpec
): Promise<void> {
  if (rt.dryRun) {
    emitResult(
      rt,
      {
        dryRun: true,
        action: spec.action,
        target: spec.target,
        summary: spec.summary,
      },
      () => `[DRY-RUN] ${spec.action} (${spec.target})\n  ${spec.summary}`
    );
    throw new DryRunAbort();
  }

  if (rt.yes) return;

  const interactiveInput = rt.isInputTTY ?? rt.isTTY;
  if (!interactiveInput) {
    throw new CliError(
      `Refusing irreversible action "${spec.action}" on ${spec.target} in non-interactive mode: ${spec.summary}. Re-run with --yes after confirming with the user.`,
      3,
      {
        code: "CONFIRMATION_REQUIRED",
        action: spec.action,
        target: spec.target,
        summary: spec.summary,
      }
    );
  }

  const ok = await rt.promptConfirm(
    `[CONFIRM] ${spec.action} (${spec.target})\n  ${spec.summary}\nProceed? [y/N] `
  );
  if (!ok) {
    throw new CliError("Cancelled by user.", 1);
  }
}
