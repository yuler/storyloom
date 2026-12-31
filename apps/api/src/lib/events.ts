import type { DataChangedEvent, DataChangedResource } from "@storyloom/shared";
import type { Context } from "hono";

export type DataChangedListener = (event: DataChangedEvent) => void;

export interface DataEventHint {
  resources?: DataChangedResource[];
  episodeId?: string;
  projectId?: string;
  characterId?: string;
  shotId?: string;
}

const requestHints = new WeakMap<Request, DataEventHint>();

/**
 * Attach entity scope (episodeId / projectId / shotId) from a mutation route so
 * SSE `data_changed` events never fall back to global `["episode"]` invalidations.
 */
export function setDataEventHint(c: Context, hint: DataEventHint): void {
  const prev = requestHints.get(c.req.raw);
  requestHints.set(c.req.raw, prev ? { ...prev, ...hint } : hint);
}

export function getDataEventHint(c: Context): DataEventHint | undefined {
  return requestHints.get(c.req.raw);
}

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
  // Read-only LLM suggestion endpoints do not mutate persisted state.
  if (
    /^\/api\/shots\/[^/]+\/refine$/.test(path) ||
    /^\/api\/episodes\/[^/]+\/storyboard\/refine-shot$/.test(path) ||
    /^\/api\/characters\/[^/]+\/refine-hint$/.test(path)
  ) {
    return null;
  }

  if (path.startsWith("/api/projects")) {
    const match = path.match(/^\/api\/projects\/([^/]+)/);
    const projectId = match?.[1];
    if (path.endsWith("/import-bundle")) {
      return {
        resources: ["projects", "episodes", "characters", "assets"],
        ...(projectId ? { projectId } : {}),
      };
    }
    if (/^\/api\/projects\/[^/]+\/assets$/.test(path)) {
      return {
        resources: ["projects", "assets"],
        ...(projectId ? { projectId } : {}),
      };
    }
    if (/^\/api\/projects\/[^/]+\/episodes$/.test(path)) {
      return {
        resources: ["projects"],
        ...(projectId ? { projectId } : {}),
      };
    }
    return {
      resources: ["projects"],
      ...(projectId ? { projectId } : {}),
    };
  }
  if (path.startsWith("/api/episodes")) {
    const match = path.match(/^\/api\/episodes\/([^/]+)/);
    const episodeId = match?.[1];
    // Canvas auto-saves only mutate the episode canvas, not project summaries or shots.
    if (/^\/api\/episodes\/[^/]+\/canvas$/.test(path)) {
      return {
        resources: ["episodes"],
        ...(episodeId ? { episodeId } : {}),
      };
    }
    const resources: DataChangedResource[] = ["episodes", "projects", "shots"];
    return {
      resources,
      ...(episodeId ? { episodeId } : {}),
    };
  }
  if (path.startsWith("/api/scenes")) {
    return {
      resources: ["episodes", "shots"],
    };
  }
  if (path.startsWith("/api/shots")) {
    const match = path.match(/^\/api\/shots\/([^/]+)/);
    const shotId = match && match[1] !== "order" ? match[1] : undefined;
    return {
      resources: ["shots", "episodes"],
      ...(shotId ? { shotId } : {}),
    };
  }
  if (path.startsWith("/api/generations")) {
    return { resources: ["generations"] };
  }
  if (path.startsWith("/api/characters")) {
    const match = path.match(/^\/api\/characters\/([^/]+)/);
    const characterId = match && match[1] !== "order" ? match[1] : undefined;
    return {
      resources: ["characters"],
      ...(characterId ? { characterId } : {}),
    };
  }
  if (path.startsWith("/api/project-assets")) {
    return { resources: ["projects", "assets"] };
  }
  if (path.startsWith("/api/assets")) {
    return { resources: ["assets"] };
  }
  if (path === "/api/storage/cleanup") {
    return { resources: ["generations", "assets", "episodes", "projects"] };
  }
  return null;
}
