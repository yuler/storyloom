import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { DataChangedEvent, QueueSnapshot } from "@storyloom/shared";
import { api } from "@/lib/api";
import {
  applyDataChangedToCache,
  syncQueueSnapshotToCache,
} from "@/lib/sseCache";

export const QUEUE_KEY = ["queue"] as const;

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
      syncQueueSnapshotToCache(queryClient, prev, next);
    };

    const onDataChanged = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as DataChangedEvent;
        applyDataChangedToCache(queryClient, payload);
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
