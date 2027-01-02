import type { ColabSessionInfo } from "@storyloom/colab";

/** GPUs confirmed to meet MiniMax H3 requirements (CC >= 8.0, L4 class and above). */
const QUALIFYING_GPUS = new Set([
  "L4",
  "A100",
  "G4",
  "H100",
  "H200",
  "B200",
  "L40",
  "L40S",
  "A10G",
  "A10",
]);

/** GPUs strictly below L4 (CC < 8.0) that cannot run MiniMax H3. */
const BELOW_L4_GPUS = new Set([
  "T4",
  "V100",
  "P100",
  "P4",
  "K80",
  "M60",
]);

export function normalizeGpuToken(gpu: string): string {
  return gpu
    .trim()
    .toUpperCase()
    .replace(/^(?:NVIDIA|TESLA)\s+/, "");
}

/** True when a Colab session is a GPU runtime (excludes pure CPU and TPU runtimes). */
export function isGpuSession(
  info: Pick<ColabSessionInfo, "variant" | "gpu">
): boolean {
  if (info.variant.trim().toUpperCase() !== "GPU") return false;
  const token = normalizeGpuToken(info.gpu);
  return token !== "" && token !== "CPU" && token !== "NONE";
}

/** True when this Colab session has an L4-class or higher GPU suitable for MiniMax H3. */
export function isQualifyingGpuSession(
  info: Pick<ColabSessionInfo, "variant" | "gpu">
): boolean {
  if (!isGpuSession(info)) return false;
  return QUALIFYING_GPUS.has(normalizeGpuToken(info.gpu));
}

/** True when this Colab session is a GPU runtime below L4 (e.g. T4, V100) that should be rejected. */
export function isBelowL4GpuSession(
  info: Pick<ColabSessionInfo, "variant" | "gpu">
): boolean {
  if (!isGpuSession(info)) return false;
  return BELOW_L4_GPUS.has(normalizeGpuToken(info.gpu));
}
