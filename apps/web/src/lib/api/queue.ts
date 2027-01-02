import type {
  ColabShotStatusFilter,
  ColabUsageResponse,
  ColabUsageView,
  ColabWatchView,
  EnqueueFilter,
  GenerationView,
  QueueSnapshot,
  ShotReviewStatus,
  UsageProviderFilter,
  UsageRange,
  UsageResponse,
} from "@storyloom/shared";
import { jsonInit, request } from "./core";

export interface EnqueueResult {
  queued: Array<{ shotId: string; generationId: string; taskId: string }>;
  skipped: Array<{ shotId: string; shotName: string; reason: string }>;
}

export const queueApi = {
  get: () => request<QueueSnapshot>("/api/queue"),
  sync: () =>
    request<{ balance: number | null; ratePerHour: number | null }>(
      "/api/queue/sync",
      jsonInit("POST", {})
    ),
  startWatch: (
    data: {
      budget?: number | null;
      idleTimeoutMin?: number;
      autoStopWhenDone?: boolean;
    } = {}
  ) =>
    request<{ watch: ColabWatchView }>(
      "/api/queue/watch/start",
      jsonInit("POST", data)
    ),
  stopWatch: () =>
    request<{ ok: boolean }>("/api/queue/watch/stop", jsonInit("POST", {})),
  createSession: (
    data: {
      gpu?: string;
      budget?: number | null;
      idleTimeoutMin?: number;
      autoStopWhenDone?: boolean;
    } = {}
  ) => request<unknown>("/api/queue/session", jsonInit("POST", data)),
  stopSession: () =>
    request<{ ok: boolean }>("/api/queue/session/stop", jsonInit("POST", {})),
  extendSession: (minutes?: number) =>
    request<{ ok: boolean; idleDeadlineAt: string }>(
      "/api/queue/session/extend",
      jsonInit("POST", minutes ? { minutes } : {})
    ),
  setAutoStop: (enabled: boolean) =>
    request<{ ok: boolean; autoStopWhenDone: boolean }>(
      "/api/queue/session/auto-stop",
      jsonInit("POST", { enabled })
    ),
  addBudget: (add: number) =>
    request<{ budget: number }>(
      "/api/queue/session/budget",
      jsonInit("POST", { add })
    ),
  reorderTasks: (taskIds: string[]) =>
    request<{ ok: boolean }>(
      "/api/queue/tasks/reorder",
      jsonInit("POST", { taskIds })
    ),
  stopExternalSession: (name: string) =>
    request<{ ok: boolean }>(
      `/api/queue/sessions/${encodeURIComponent(name)}/stop`,
      jsonInit("POST", {})
    ),
  enqueue: (data: {
    shotIds?: string[];
    episodeId?: string;
    sceneId?: string;
    filter?: EnqueueFilter;
    statuses?: ShotReviewStatus[];
    note?: string;
  }) => request<EnqueueResult>("/api/queue/enqueue", jsonInit("POST", data)),
  start: (data: { budget?: number } = {}) =>
    request<unknown>("/api/queue/start", jsonInit("POST", data)),
  stop: () => request<unknown>("/api/queue/stop", jsonInit("POST", {})),
  refreshBalance: () =>
    request<{ balance: number | null; ratePerHour: number | null }>(
      "/api/queue/balance",
      jsonInit("POST", {})
    ),
  cancelTask: (id: string) =>
    request<{ ok: boolean }>(`/api/queue/tasks/${id}`, { method: "DELETE" }),
  retryTask: (id: string) =>
    request<EnqueueResult>(
      `/api/queue/tasks/${id}/retry`,
      jsonInit("POST", {})
    ),
  clearFinished: () =>
    request<{ ok: boolean; cleared: number }>(
      "/api/queue/tasks/clear-finished",
      jsonInit("POST", {})
    ),
};

export const generationsApi = {
  list: (episodeId: string) =>
    request<GenerationView[]>(`/api/generations?episodeId=${episodeId}`),
  update: (id: string, data: { note?: string; discarded?: boolean }) =>
    request<{
      id: string;
      shotId: string;
      status: string;
      note: string;
      discardedAt: string | null;
      completedAt: string | null;
    }>(`/api/generations/${id}`, jsonInit("PATCH", data)),
  purgeDiscarded: (data: { episodeId?: string; shotId?: string } = {}) =>
    request<{ ok: boolean; deletedCount: number; freedBytes: number }>(
      "/api/generations/purge-discarded",
      jsonInit("POST", data)
    ),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/api/generations/${id}`, { method: "DELETE" }),
};

export const usageApi = {
  list: (params?: {
    range?: UsageRange;
    provider?: UsageProviderFilter;
    page?: number;
    pageSize?: number;
  }) => {
    const search = new URLSearchParams();
    if (params?.range) search.set("range", params.range);
    if (params?.provider) search.set("provider", params.provider);
    if (params?.page) search.set("page", String(params.page));
    if (params?.pageSize) search.set("pageSize", String(params.pageSize));
    const qs = search.toString();
    return request<UsageResponse>(`/api/usage${qs ? `?${qs}` : ""}`);
  },
  colab: (params?: {
    range?: UsageRange;
    view?: ColabUsageView;
    gpu?: string;
    mode?: string;
    status?: ColabShotStatusFilter;
    account?: string;
    project?: string;
    episode?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const search = new URLSearchParams();
    if (params?.range) search.set("range", params.range);
    if (params?.view) search.set("view", params.view);
    if (params?.gpu && params.gpu !== "all") search.set("gpu", params.gpu);
    if (params?.mode && params.mode !== "all") search.set("mode", params.mode);
    if (params?.status && params.status !== "all")
      search.set("status", params.status);
    if (params?.account && params.account !== "all")
      search.set("account", params.account);
    if (params?.project && params.project !== "all")
      search.set("project", params.project);
    if (params?.episode && params.episode !== "all")
      search.set("episode", params.episode);
    if (params?.page) search.set("page", String(params.page));
    if (params?.pageSize) search.set("pageSize", String(params.pageSize));
    const qs = search.toString();
    return request<ColabUsageResponse>(
      `/api/usage/colab${qs ? `?${qs}` : ""}`
    );
  },
};
