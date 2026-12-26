import type { DataChangedEvent, DataChangedResource } from "@storyloom/shared";

export type DataChangedListener = (event: DataChangedEvent) => void;

export interface DataEventBus {
  emit(event: Omit<DataChangedEvent, "at">): void;
  subscribe(listener: DataChangedListener): () => void;
}

export function createDataEventBus(): DataEventBus {
  const listeners = new Set<DataChangedListener>();
  return {
    emit(event) {
      const payload: DataChangedEvent = {
        ...event,
        at: new Date().toISOString(),
      };
      for (const listener of listeners) {
        try {
          listener(payload);
        } catch {
          // Ignore individual SSE subscriber errors.
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Map an API mutation path to the resources that Web queries should invalidate. */
export function resolveMutationResources(
  path: string
): Omit<DataChangedEvent, "at"> | null {
  if (path.startsWith("/api/projects")) {
    const match = path.match(/^\/api\/projects\/([^/]+)/);
    const resources: DataChangedResource[] = path.endsWith("/import-bundle")
      ? ["projects", "episodes", "characters", "assets"]
      : ["projects", "episodes"];
    return {
      resources,
      ...(match ? { projectId: match[1] } : {}),
    };
  }
  if (path.startsWith("/api/episodes")) {
    const match = path.match(/^\/api\/episodes\/([^/]+)/);
    const resources: DataChangedResource[] = ["episodes", "projects", "shots"];
    return {
      resources,
      ...(match ? { episodeId: match[1] } : {}),
    };
  }
  if (path.startsWith("/api/shots")) {
    return { resources: ["shots", "episodes"] };
  }
  if (path.startsWith("/api/generations")) {
    return { resources: ["generations", "episodes"] };
  }
  if (path.startsWith("/api/characters")) {
    const match = path.match(/^\/api\/characters\/([^/]+)/);
    return {
      resources: ["characters"],
      ...(match ? { characterId: match[1] } : {}),
    };
  }
  if (path.startsWith("/api/project-assets")) {
    return { resources: ["projects", "episodes", "assets"] };
  }
  if (path.startsWith("/api/assets")) {
    return { resources: ["assets"] };
  }
  return null;
}
