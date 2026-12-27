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

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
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
