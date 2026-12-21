import type { GenerationView, QueueSnapshot } from "@storyloom/shared";

const PHASE_LABEL: Record<string, string> = {
  allocate: "分配 GPU",
  upload: "同步至 Colab",
  setup: "预热 Colab",
  render: "等待渲染",
  stop: "收尾中",
};

/** Human-readable status for a generation, using live queue state when active. */
export function generationStatusLabel(
  gen: Pick<GenerationView, "id" | "status" | "error">,
  queue?: QueueSnapshot
): string {
  switch (gen.status) {
    case "queued":
      return "排队中";
    case "running":
      if (queue?.currentGenerationId === gen.id) return "Colab 生成中";
      return PHASE_LABEL[queue?.phase ?? "render"] ?? "运行中";
    case "done":
      return "完成";
    case "failed":
      return gen.error ? `失败：${gen.error}` : "失败";
    default:
      return "已跳过";
  }
}

/** Generations of one shot, oldest first, with v1/v2... labels. */
export function labelGenerations(
  list: GenerationView[] | undefined
): Array<GenerationView & { label: string }> {
  return [...(list ?? [])]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((g, i) => ({ ...g, label: `v${i + 1}` }));
}
