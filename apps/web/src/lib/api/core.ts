export const CLIENT_ID_HEADER = "X-Storyloom-Client-Id";

function createLocalClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Per-tab identifier sent on Web mutations so SSE `data_changed` skips self-echoes. */
export const LOCAL_CLIENT_ID = createLocalClientId();

export function getApiErrorMessage(
  err: unknown,
  fallback = "操作失败"
): string {
  if (!(err instanceof Error)) return fallback;
  const match = /^API \d+:\s*([\s\S]+)$/.exec(err.message);
  if (match) {
    try {
      const parsed = JSON.parse(match[1]!) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error.trim().length > 0) {
        return parsed.error;
      }
    } catch {
      // Keep original message when body is not JSON.
    }
  }
  return err.message || fallback;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  let finalInit = init;
  if (MUTATION_METHODS.has(method)) {
    const headers = new Headers(init?.headers);
    if (!headers.has(CLIENT_ID_HEADER)) {
      headers.set(CLIENT_ID_HEADER, LOCAL_CLIENT_ID);
    }
    finalInit = { ...init, headers };
  }
  const res = await fetch(url, finalInit);
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`API ${res.status}: ${text}`);
  }
  return (await res.json()) as T;
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
