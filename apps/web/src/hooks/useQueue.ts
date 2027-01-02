import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { DataChangedEvent, QueueSnapshot } from "@storyloom/shared";
import { api } from "@/lib/api";
import { LOCAL_CLIENT_ID } from "@/lib/api/core";
import {
  applyDataChangedToCache,
  syncQueueSnapshotToCache,
} from "@/lib/sseCache";

export const QUEUE_KEY = ["queue"] as const;

let mountSyncingState = false;
const mountSyncListeners = new Set<() => void>();

function setMountSyncing(next: boolean): void {
  if (mountSyncingState === next) return;
  mountSyncingState = next;
  for (const listener of mountSyncListeners) listener();
}

function useMountSyncing(): boolean {
  return useSyncExternalStore(
    (cb) => {
      mountSyncListeners.add(cb);
      return () => {
        mountSyncListeners.delete(cb);
      };
    },
    () => mountSyncingState
  );
}

/**
 * Mounts the single /api/events SSE subscription and initial Colab sync without
 * forcing the root WorkspaceLayout to re-render on every queue tick.
 */
export function QueueEventSync(): null {
  const queryClient = useQueryClient();
  const mountSyncAttemptedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void queryClient
      .ensureQueryData({ queryKey: QUEUE_KEY, queryFn: api.queue.get })
      .then((data) => {
        if (cancelled || mountSyncAttemptedRef.current) return;
        mountSyncAttemptedRef.current = true;
        if (!data.session && !data.syncing) {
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
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [queryClient]);

  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onmessage = (event) => {
      try {
        const next = JSON.parse(event.data) as QueueSnapshot;
        if (!next || !Array.isArray(next.tasks)) return;
        const prev = queryClient.getQueryData<QueueSnapshot>(QUEUE_KEY);
        queryClient.setQueryData(QUEUE_KEY, next);
        syncQueueSnapshotToCache(queryClient, prev, next);
      } catch {
        // Ignore malformed SSE payloads.
      }
    };

    const onDataChanged = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as DataChangedEvent;
        applyDataChangedToCache(queryClient, payload, LOCAL_CLIENT_ID);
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

  return null;
}

/**
 * Subscribe to the live queue snapshot in leaf components that actually display
 * queue state. Pass `enabled = false` to avoid subscribing when inactive.
 */
export function useQueueSnapshot(enabled = true): QueueSnapshot | undefined {
  const query = useQuery({
    queryKey: QUEUE_KEY,
    queryFn: api.queue.get,
    enabled,
    subscribed: enabled,
  });
  const mountSyncing = useMountSyncing();

  return useMemo(() => {
    if (!enabled || !query.data) return undefined;
    if (mountSyncing) {
      return { ...query.data, syncing: true };
    }
    return query.data;
  }, [enabled, query.data, mountSyncing]);
}
