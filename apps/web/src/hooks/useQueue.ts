import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { DataChangedEvent, QueueSnapshot } from "@storyloom/shared";
import { api } from "@/lib/api";

export const QUEUE_KEY = ["queue"] as const;

/** Task/run changes that should refresh episode generations. */
function signature(s: QueueSnapshot): string {
  return `${s.running}|${s.tasks.map((t) => `${t.id}:${t.status}`).join(",")}`;
}

/** Live queue state + live data invalidation via /api/events SSE. */
export function useQueue(): QueueSnapshot | undefined {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUEUE_KEY, queryFn: api.queue.get });
  const mountSyncAttemptedRef = useRef(false);
  const [mountSyncing, setMountSyncing] = useState(false);

  const needsMountSync = Boolean(
    query.data &&
      !mountSyncAttemptedRef.current &&
      !query.data.session &&
      !query.data.syncing
  );

  useEffect(() => {
    if (!query.data || mountSyncAttemptedRef.current) return;
    mountSyncAttemptedRef.current = true;
    if (!query.data.session && !query.data.syncing) {
      setMountSyncing(true);
      void api.queue
        .sync()
        .catch(() => {
          // Errors are pushed back via SSE as `queue.colabError`.
        })
        .finally(() => {
          setMountSyncing(false);
        });
    }
  }, [query.data]);

  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onmessage = (event) => {
      const next = JSON.parse(event.data) as QueueSnapshot;
      const prev = queryClient.getQueryData<QueueSnapshot>(QUEUE_KEY);
      queryClient.setQueryData(QUEUE_KEY, next);
      if (!prev || signature(prev) !== signature(next)) {
        void queryClient.invalidateQueries({ queryKey: ["generations"] });
        const prevDoneIds = new Set(
          (prev?.tasks ?? [])
            .filter((t) => t.status === "done")
            .map((t) => t.id)
        );
        const newlyDone = next.tasks.some(
          (t) => t.status === "done" && !prevDoneIds.has(t.id)
        );
        if (newlyDone) {
          void queryClient.invalidateQueries({ queryKey: ["episode"] });
        }
      }
    };

    const onDataChanged = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as DataChangedEvent;
        const resources = new Set(payload.resources);
        if (resources.has("projects")) {
          void queryClient.invalidateQueries({ queryKey: ["projects"] });
        }
        if (resources.has("characters")) {
          void queryClient.invalidateQueries({ queryKey: ["characters"] });
        }
        if (resources.has("episodes") || resources.has("shots")) {
          if (payload.episodeId) {
            void queryClient.invalidateQueries({
              queryKey: ["episode", payload.episodeId],
            });
          } else {
            void queryClient.invalidateQueries({ queryKey: ["episode"] });
          }
        }
        if (resources.has("projects") || resources.has("assets")) {
          void queryClient.invalidateQueries({ queryKey: ["projectAssets"] });
        }
        if (resources.has("generations")) {
          void queryClient.invalidateQueries({ queryKey: ["generations"] });
        }
      } catch {
        // Ignore malformed SSE payloads.
      }
    };

    source.addEventListener("data_changed", onDataChanged);
    return () => {
      source.removeEventListener("data_changed", onDataChanged);
      source.close();
    };
  }, [queryClient]);

  if (!query.data) return undefined;
  if (mountSyncing || needsMountSync) {
    return { ...query.data, syncing: true };
  }
  return query.data;
}
