import {
  getActiveGenerations,
  type EnqueueFilter,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";

export interface BatchEnqueueOption {
  filter: EnqueueFilter;
  shortcut: string;
  label: string;
  desc: string;
  count: number;
}

export interface BatchEnqueueSummary {
  counts: {
    all: number;
    needs_rerun: number;
    needs_rerun_and_pending: number;
    unrendered: number;
    not_ok: number;
    rendered: number;
  };
  primary: {
    filter: EnqueueFilter;
    label: string;
    isRerun: boolean;
  };
  options: BatchEnqueueOption[];
}

export function computeBatchEnqueueSummary(
  shots: Shot[],
  generationsByShotId: Map<string, GenerationView[]>
): BatchEnqueueSummary {
  let needsRerun = 0;
  let pending = 0;
  let notOk = 0;
  let unrendered = 0;
  let rendered = 0;

  for (const s of shots) {
    const status = s.reviewStatus ?? "unreviewed";
    if (status === "needs_rerun") needsRerun += 1;
    if (status === "pending") pending += 1;
    if (status !== "ok") notOk += 1;
    const activeDone = getActiveGenerations(
      generationsByShotId.get(s.id)
    ).some((g) => g.status === "done");
    if (activeDone) rendered += 1;
    else unrendered += 1;
  }

  const counts = {
    all: shots.length,
    needs_rerun: needsRerun,
    needs_rerun_and_pending: needsRerun + pending,
    unrendered,
    not_ok: notOk,
    rendered,
  };

  const primary: BatchEnqueueSummary["primary"] =
    counts.needs_rerun > 0
      ? {
          filter: "needs_rerun",
          label: `重跑待改 (${counts.needs_rerun})`,
          isRerun: true,
        }
      : counts.rendered > 0 && counts.unrendered > 0
        ? {
            filter: "unrendered",
            label: `补跑未出片 (${counts.unrendered})`,
            isRerun: false,
          }
        : {
            filter: "all",
            label: "批量生成",
            isRerun: false,
          };

  const options: BatchEnqueueOption[] = [
    {
      filter: "needs_rerun",
      shortcut: "1",
      label: "待重跑",
      desc: "仅入队标记为待重跑的镜头",
      count: counts.needs_rerun,
    },
    {
      filter: "needs_rerun_and_pending",
      shortcut: "2",
      label: "待重跑 + 待定",
      desc: "入队待重跑和待定的镜头",
      count: counts.needs_rerun_and_pending,
    },
    {
      filter: "unrendered",
      shortcut: "3",
      label: "未出片",
      desc: "仅尚未生成可用视频的镜头",
      count: counts.unrendered,
    },
    {
      filter: "not_ok",
      shortcut: "4",
      label: "未 OK",
      desc: "跳过已标记 OK 的镜头",
      count: counts.not_ok,
    },
    {
      filter: "all",
      shortcut: "5",
      label: "全部镜头",
      desc: "无论状态，本集全部入队",
      count: counts.all,
    },
  ];

  return { counts, primary, options };
}
