export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export interface ParsedApiError {
  message: string;
  code?: string;
  details?: unknown;
  body?: unknown;
}

export interface StoryloomApiErrorOptions {
  status: number;
  code?: string;
  details?: unknown;
  body?: unknown;
  isNetworkError?: boolean;
  cause?: unknown;
}

export class StoryloomApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;
  readonly body?: unknown;
  readonly isNetworkError: boolean;

  constructor(message: string, options: StoryloomApiErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "StoryloomApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.body = options.body;
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

export async function parseApiErrorResponse(
  res: Response
): Promise<ParsedApiError> {
  const raw = await res.text().catch(() => res.statusText || "");
  if (!raw) {
    return { message: `HTTP ${res.status}` };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      const rec = parsed as Record<string, unknown>;
      const message =
        typeof rec.error === "string" && rec.error
          ? rec.error
          : typeof rec.message === "string" && rec.message
            ? rec.message
            : JSON.stringify(parsed);
      const code = typeof rec.code === "string" && rec.code ? rec.code : undefined;
      const details = "details" in rec ? rec.details : undefined;
      return { message, code, details, body: parsed };
    }
    if (typeof parsed === "string" && parsed) {
      return { message: parsed, body: parsed };
    }
    return { message: JSON.stringify(parsed), body: parsed };
  } catch {
    return { message: raw, body: raw };
  }
}

const DEFAULT_HTTP_TIMEOUT_MS = 120_000;

export class StoryloomHttpClient {
  readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(baseUrl: string, fetchImpl?: FetchLike) {
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new Error(`Invalid Storyloom API URL: "${baseUrl}"`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Unsupported API URL protocol: "${parsed.protocol}"`);
    }
    if (parsed.search || parsed.hash) {
      throw new Error(`API base URL must not contain query or hash: "${baseUrl}"`);
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl =
      fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async send(path: string, init?: RequestInit): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    const requestInit: RequestInit = {
      redirect: "error",
      signal: init?.signal ?? AbortSignal.timeout(DEFAULT_HTTP_TIMEOUT_MS),
      ...init,
    };
    let res: Response;
    try {
      res = await this.fetchImpl(url, requestInit);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new StoryloomApiError(msg, {
        status: 0,
        isNetworkError: true,
        cause: err,
      });
    }

    if (!res.ok) {
      const parsed = await parseApiErrorResponse(res);
      throw new StoryloomApiError(parsed.message, {
        status: res.status,
        code: parsed.code,
        details: parsed.details,
        body: parsed.body,
        isNetworkError: false,
      });
    }

    return res;
  }

  async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.send(path, init);
    if (res.status === 204) {
      return undefined as T;
    }
    const text = await res.text();
    if (!text) {
      return undefined as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch (err) {
      throw new StoryloomApiError(
        `Invalid JSON response from ${path}: ${err instanceof Error ? err.message : String(err)}`,
        { status: res.status, body: text, isNetworkError: false, cause: err }
      );
    }
  }

  async requestBytes(
    path: string,
    init?: RequestInit
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const res = await this.send(path, init);
    const buf = await res.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      contentType:
        res.headers.get("content-type") ?? "application/octet-stream",
    };
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "GET" });
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  }

  put<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "DELETE" });
  }

  postForm<T>(path: string, form: FormData): Promise<T> {
    return this.request<T>(path, {
      method: "POST",
      body: form,
    });
  }
}
