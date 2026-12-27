import { normalizeApiUrl } from "./storyloom.ts";

export interface SseEventDecision {
  shouldRefresh: boolean;
  nextQueueSignature: string | null;
}

/**
 * Computes a compact signature from a `/api/events` QueueSnapshot message so we
 * only refresh the sidebar when queue state or task statuses actually change.
 */
export function computeQueueEventSignature(rawData: string): string | null {
  try {
    const parsed = JSON.parse(rawData) as {
      running?: unknown;
      tasks?: Array<{ id?: unknown; status?: unknown }>;
    };
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.tasks)) {
      return null;
    }
    const running = String(Boolean(parsed.running));
    const tasksSig = parsed.tasks
      .map((t) => `${String(t.id ?? "")}:${String(t.status ?? "")}`)
      .join(",");
    return `${running}|${tasksSig}`;
  } catch {
    return null;
  }
}

/**
 * Decides whether an incoming SSE event should trigger a sidebar refresh.
 */
export function evaluateSseRefresh(params: {
  eventType: "data_changed" | "generation_updated" | "message";
  rawData: string;
  prevQueueSignature: string | null;
}): SseEventDecision {
  const { eventType, rawData, prevQueueSignature } = params;
  if (eventType === "data_changed" || eventType === "generation_updated") {
    return { shouldRefresh: true, nextQueueSignature: prevQueueSignature };
  }

  const nextSig = computeQueueEventSignature(rawData);
  if (nextSig === null) {
    return { shouldRefresh: false, nextQueueSignature: prevQueueSignature };
  }
  // Ignore the initial snapshot immediately on connect; refresh on subsequent changes.
  if (prevQueueSignature === null) {
    return { shouldRefresh: false, nextQueueSignature: nextSig };
  }
  return {
    shouldRefresh: nextSig !== prevQueueSignature,
    nextQueueSignature: nextSig,
  };
}

export interface StoryloomSseClient {
  connect(apiUrl: string): void;
  close(): void;
}

/**
 * Lightweight EventSource client for `${apiUrl}/api/events` with debounced
 * refresh callbacks and clean teardown on API URL change or page unload.
 */
export function createStoryloomSseClient(params: {
  onRefresh: () => void;
  debounceMs?: number;
}): StoryloomSseClient {
  const debounceMs = params.debounceMs ?? 500;
  let source: EventSource | null = null;
  let currentUrl = "";
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let prevQueueSignature: string | null = null;

  function scheduleRefresh(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      params.onRefresh();
    }, debounceMs);
  }

  function close(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (source) {
      source.close();
      source = null;
    }
    currentUrl = "";
    prevQueueSignature = null;
  }

  function connect(apiUrl: string): void {
    if (typeof EventSource === "undefined") return;
    const normalized = normalizeApiUrl(apiUrl);
    const eventsUrl = `${normalized}/api/events`;
    if (source && currentUrl === eventsUrl) {
      return;
    }

    close();
    currentUrl = eventsUrl;

    try {
      const nextSource = new EventSource(eventsUrl);
      source = nextSource;

      const handleNamedRefresh = (
        eventType: "data_changed" | "generation_updated",
      ) => (event: MessageEvent) => {
        const decision = evaluateSseRefresh({
          eventType,
          rawData: typeof event.data === "string" ? event.data : "",
          prevQueueSignature,
        });
        prevQueueSignature = decision.nextQueueSignature;
        if (decision.shouldRefresh) {
          scheduleRefresh();
        }
      };

      nextSource.addEventListener(
        "data_changed",
        handleNamedRefresh("data_changed"),
      );
      nextSource.addEventListener(
        "generation_updated",
        handleNamedRefresh("generation_updated"),
      );
      nextSource.onmessage = (event) => {
        const decision = evaluateSseRefresh({
          eventType: "message",
          rawData: typeof event.data === "string" ? event.data : "",
          prevQueueSignature,
        });
        prevQueueSignature = decision.nextQueueSignature;
        if (decision.shouldRefresh) {
          scheduleRefresh();
        }
      };
    } catch {
      close();
    }
  }

  return { connect, close };
}
