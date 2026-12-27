export interface CliRuntime {
  apiUrl: string;
  forceJson: boolean;
  yes: boolean;
  dryRun: boolean;
  isTTY: boolean;
  fetchImpl: typeof fetch;
  writeOut: (text: string) => void;
  writeErr: (text: string) => void;
  readStdin: () => Promise<string>;
  promptConfirm: (message: string) => Promise<boolean>;
}

/** Thrown internally when `--dry-run` emits a preview summary and exits 0. */
export class DryRunAbort extends Error {
  constructor() {
    super("Dry run completed");
    this.name = "DryRunAbort";
  }
}

export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode = 1,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "CliError";
  }
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
  }

  async request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, init);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new CliError(
        `Cannot reach Storyloom API at ${this.baseUrl} (${msg}). Start the API server with: mise run api:dev`,
        2
      );
    }

    if (!res.ok) {
      const raw = await res.text().catch(() => res.statusText);
      let parsed: unknown = raw;
      try {
        parsed = JSON.parse(raw);
      } catch {
        // Keep raw text
      }
      const errMsg =
        typeof parsed === "object" &&
        parsed !== null &&
        "error" in parsed &&
        typeof (parsed as { error: unknown }).error === "string"
          ? (parsed as { error: string }).error
          : typeof parsed === "string"
            ? parsed
            : JSON.stringify(parsed);
      throw new CliError(`API ${res.status}: ${errMsg}`, 1, {
        status: res.status,
        body: parsed,
      });
    }

    return (await res.json()) as T;
  }

  async requestBytes(path: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new CliError(
        `Cannot reach Storyloom API at ${this.baseUrl} (${msg}). Start the API server with: mise run api:dev`,
        2
      );
    }
    if (!res.ok) {
      const raw = await res.text().catch(() => res.statusText);
      throw new CliError(`API ${res.status}: ${raw}`, 1);
    }
    const buf = await res.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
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
