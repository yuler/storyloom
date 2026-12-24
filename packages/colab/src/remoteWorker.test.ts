import { describe, expect, test } from "bun:test";
import path from "node:path";

describe("remote_worker.py lazy ref2va prefetch", () => {
  test("passes Python unit tests", () => {
    const testFile = path.resolve(import.meta.dir, "../remote/test_remote_worker.py");
    const proc = Bun.spawnSync(["python3", "-m", "unittest", testFile], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (proc.exitCode !== 0) {
      throw new Error(
        `Python unittest failed (exit ${proc.exitCode}):\n${proc.stderr.toString()}`
      );
    }
    expect(proc.exitCode).toBe(0);
  });
});
